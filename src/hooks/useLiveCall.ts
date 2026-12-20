import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageMode, VoiceName } from '../types/ultron.ts';

export type LiveCallStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface LiveCallTurn {
  userText: string;
  aiText: string;
}

interface UseLiveCallOptions {
  languageMode: LanguageMode;
  voiceName: VoiceName;
  onError: (message: string) => void;
  onCallEndedWithTurns?: (turns: LiveCallTurn[]) => void;
}

function resampleFloat32To16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const targetLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(targetLength);
  for (let i = 0; i < targetLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

function float32ToPcm16Base64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(i * 2, int16, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(len / 2);
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function useLiveCall({
  languageMode,
  voiceName,
  onError,
  onCallEndedWithTurns,
}: UseLiveCallOptions) {
  const [callStatus, setCallStatus] = useState<LiveCallStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [liveAiTranscript, setLiveAiTranscript] = useState('');
  const [callAudioLevel, setCallAudioLevel] = useState(0);
  const [callFrequencyBars, setCallFrequencyBars] = useState<number[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const callActiveRef = useRef<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number>(0);

  const currentUserTurnRef = useRef<string>('');
  const currentAiTurnRef = useRef<string>('');
  const completedTurnsRef = useRef<LiveCallTurn[]>([]);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onCallEndedWithTurnsRef = useRef(onCallEndedWithTurns);
  onCallEndedWithTurnsRef.current = onCallEndedWithTurns;

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const clearScheduledPlayback = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsAiSpeaking(false);
  }, []);

  const stopVisualizer = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setCallAudioLevel(0);
    setCallFrequencyBars([]);
  }, []);

  const startVisualizer = useCallback(() => {
    const dataArray = new Uint8Array(64);
    const tick = () => {
      if (!callActiveRef.current) return;

      const playingAi = activeSourcesRef.current.size > 0;
      const analyser = playingAi
        ? outputAnalyserRef.current
        : !isMutedRef.current
          ? inputAnalyserRef.current
          : null;

      if (analyser) {
        analyser.getByteFrequencyData(dataArray);
        const bars: number[] = [];
        let sum = 0;
        const count = 24;
        const step = Math.max(1, Math.floor(dataArray.length / count));
        for (let i = 0; i < count; i++) {
          const v = dataArray[i * step] / 255;
          bars.push(v);
          sum += v;
        }
        setCallAudioLevel(sum / count);
        setCallFrequencyBars(bars);
      } else {
        setCallAudioLevel(0);
        setCallFrequencyBars([]);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const commitTurnIfNonEmpty = useCallback(() => {
    const u = currentUserTurnRef.current.trim();
    const a = currentAiTurnRef.current.trim();
    if (u || a) {
      completedTurnsRef.current.push({ userText: u, aiText: a });
      currentUserTurnRef.current = '';
      currentAiTurnRef.current = '';
    }
  }, []);

  const cleanupResources = useCallback(
    (notifyTurns: boolean) => {
      callActiveRef.current = false;

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      stopVisualizer();
      clearScheduledPlayback();

      if (processorRef.current) {
        try {
          processorRef.current.onaudioprocess = null;
          processorRef.current.disconnect();
        } catch {
          // Ignore
        }
        processorRef.current = null;
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }

      if (wsRef.current) {
        try {
          if (
            wsRef.current.readyState === WebSocket.OPEN ||
            wsRef.current.readyState === WebSocket.CONNECTING
          ) {
            wsRef.current.close();
          }
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }

      if (inputCtxRef.current) {
        void inputCtxRef.current.close().catch(() => undefined);
        inputCtxRef.current = null;
      }
      if (outputCtxRef.current) {
        void outputCtxRef.current.close().catch(() => undefined);
        outputCtxRef.current = null;
      }

      inputAnalyserRef.current = null;
      outputAnalyserRef.current = null;

      commitTurnIfNonEmpty();
      const recordedTurns = [...completedTurnsRef.current];
      completedTurnsRef.current = [];
      currentUserTurnRef.current = '';
      currentAiTurnRef.current = '';

      setCallStatus('idle');
      setIsMuted(false);
      isMutedRef.current = false;
      setCallSeconds(0);
      setLiveUserTranscript('');
      setLiveAiTranscript('');

      if (notifyTurns && recordedTurns.length > 0) {
        onCallEndedWithTurnsRef.current?.(recordedTurns);
      }
    },
    [clearScheduledPlayback, commitTurnIfNonEmpty, stopVisualizer],
  );

  const scheduleOutputPcmChunk = useCallback((base64Audio: string) => {
    const outputCtx = outputCtxRef.current;
    if (!outputCtx || !callActiveRef.current) return;

    if (outputCtx.state === 'suspended') {
      void outputCtx.resume();
    }

    const float32 = pcm16Base64ToFloat32(base64Audio);
    if (float32.length === 0) return;

    const buffer = outputCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = outputCtx.createBufferSource();
    source.buffer = buffer;

    if (outputAnalyserRef.current) {
      source.connect(outputAnalyserRef.current);
    } else {
      source.connect(outputCtx.destination);
    }

    const now = outputCtx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    setIsAiSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsAiSpeaking(false);
      }
    };

    source.start(startAt);
  }, []);

  const startCall = useCallback(async () => {
    if (callActiveRef.current) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onErrorRef.current('Live voice calling requires microphone support in your browser.');
      return;
    }

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) {
      onErrorRef.current('Web Audio is not supported in this browser.');
      return;
    }

    callActiveRef.current = true;
    completedTurnsRef.current = [];
    currentUserTurnRef.current = '';
    currentAiTurnRef.current = '';
    setLiveUserTranscript('');
    setLiveAiTranscript('');
    setCallSeconds(0);
    setIsMuted(false);
    isMutedRef.current = false;
    setCallStatus('connecting');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      callActiveRef.current = false;
      setCallStatus('idle');
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Please allow microphone access to call ULTRON AI.'
          : 'Could not access microphone for live call.';
      onErrorRef.current(msg);
      return;
    }

    if (!callActiveRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    mediaStreamRef.current = stream;

    try {
      const inputCtx = new AudioContextClass({ sampleRate: 16000 });
      const outputCtx = new AudioContextClass({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      if (inputCtx.state === 'suspended') await inputCtx.resume();
      if (outputCtx.state === 'suspended') await outputCtx.resume();

      const outputAnalyser = outputCtx.createAnalyser();
      outputAnalyser.fftSize = 128;
      outputAnalyser.smoothingTimeConstant = 0.72;
      outputAnalyser.connect(outputCtx.destination);
      outputAnalyserRef.current = outputAnalyser;

      const source = inputCtx.createMediaStreamSource(stream);
      const inputAnalyser = inputCtx.createAnalyser();
      inputAnalyser.fftSize = 128;
      inputAnalyser.smoothingTimeConstant = 0.75;
      source.connect(inputAnalyser);
      inputAnalyserRef.current = inputAnalyser;

      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      processorRef.current = processor;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/live?voice=${encodeURIComponent(
        voiceName,
      )}&lang=${encodeURIComponent(languageMode)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      processor.onaudioprocess = (event) => {
        if (!callActiveRef.current || isMutedRef.current) return;
        const activeWs = wsRef.current;
        if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;

        const channelData = event.inputBuffer.getChannelData(0);
        const resampled = resampleFloat32To16k(channelData, inputCtx.sampleRate);
        const base64 = float32ToPcm16Base64(resampled);
        activeWs.send(JSON.stringify({ type: 'audio', data: base64 }));
      };

      ws.onmessage = (event) => {
        if (!callActiveRef.current) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            error?: string;
          };

          if (msg.type === 'ready') {
            setCallStatus((prev) => {
              if (prev !== 'connected') {
                if (!timerRef.current) {
                  timerRef.current = setInterval(() => {
                    setCallSeconds((s) => s + 1);
                  }, 1000);
                }
                startVisualizer();
              }
              return 'connected';
            });
          } else if (msg.type === 'audio' && msg.data) {
            scheduleOutputPcmChunk(msg.data);
          } else if (msg.type === 'inputTranscript' && msg.text) {
            // New user speech starts a fresh turn if AI had finished speaking
            if (currentAiTurnRef.current.trim()) {
              commitTurnIfNonEmpty();
              setLiveAiTranscript('');
            }
            currentUserTurnRef.current += msg.text;
            setLiveUserTranscript(currentUserTurnRef.current);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            currentAiTurnRef.current += msg.text;
            setLiveAiTranscript(currentAiTurnRef.current);
          } else if (msg.type === 'interrupted') {
            clearScheduledPlayback();
            commitTurnIfNonEmpty();
          } else if (msg.type === 'turnComplete') {
            commitTurnIfNonEmpty();
          } else if (msg.type === 'error') {
            onErrorRef.current(msg.error || 'Live voice call disconnected.');
            cleanupResources(true);
          } else if (msg.type === 'closed') {
            cleanupResources(true);
          }
        } catch {
          // Ignore invalid JSON
        }
      };

      ws.onerror = () => {
        if (!callActiveRef.current) return;
        onErrorRef.current('Unable to maintain live voice call connection.');
        cleanupResources(true);
      };

      ws.onclose = () => {
        if (callActiveRef.current) {
          cleanupResources(true);
        }
      };
    } catch (err) {
      onErrorRef.current(
        err instanceof Error ? err.message : 'Failed to initialize live voice call.',
      );
      cleanupResources(false);
    }
  }, [
    cleanupResources,
    clearScheduledPlayback,
    commitTurnIfNonEmpty,
    languageMode,
    scheduleOutputPcmChunk,
    startVisualizer,
    voiceName,
  ]);

  const endCall = useCallback(() => {
    cleanupResources(true);
  }, [cleanupResources]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  }, []);

  const interruptAi = useCallback(() => {
    clearScheduledPlayback();
  }, [clearScheduledPlayback]);

  useEffect(() => {
    return () => {
      if (callActiveRef.current) {
        cleanupResources(false);
      }
    };
  }, [cleanupResources]);

  return {
    callStatus,
    isMuted,
    isAiSpeaking,
    callSeconds,
    liveUserTranscript,
    liveAiTranscript,
    callAudioLevel,
    callFrequencyBars,
    startCall,
    endCall,
    toggleMute,
    interruptAi,
  };
}

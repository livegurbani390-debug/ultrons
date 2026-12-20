import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageMode, VoiceName } from '../types/ultron.ts';

export type DictationAction = 'insert' | 'send' | 'cancel';

interface UseVoiceAssistantOptions {
  languageMode: LanguageMode;
  voiceName: VoiceName;
  onTranscriptReady: (text: string, action: 'insert' | 'send') => void;
  onError: (message: string) => void;
}

function getSpeechLang(mode: LanguageMode): string {
  switch (mode) {
    case 'hi':
      return 'hi-IN';
    case 'pa':
      return 'pa-IN';
    case 'hinglish':
      return 'en-IN';
    case 'en':
    case 'auto':
    default:
      return 'en-US';
  }
}

function pickSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function useVoiceAssistant({
  languageMode,
  voiceName,
  onTranscriptReady,
  onError,
}: UseVoiceAssistantOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [frequencyBars, setFrequencyBars] = useState<number[]>([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingActionRef = useRef<DictationAction>('send');
  const currentAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const currentAudioElRef = useRef<HTMLAudioElement | null>(null);
  const isListeningRef = useRef(false);

  useEffect(() => {
    isListeningRef.current = isListening;
  }, [isListening]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecordingSeconds(0);
  }, []);

  const stopVisualizerLoop = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setAudioLevel(0);
    setFrequencyBars([]);
  }, []);

  const startVisualizerLoop = useCallback((analyser: AnalyserNode) => {
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const tick = () => {
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      const bars: number[] = [];
      const step = Math.max(1, Math.floor(bufferLength / 24));
      for (let i = 0; i < 24; i++) {
        const val = dataArray[i * step] / 255;
        bars.push(val);
        sum += val;
      }
      setAudioLevel(sum / 24);
      setFrequencyBars(bars);
      rafRef.current = requestAnimationFrame(tick);
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const cleanupMicStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (currentAudioSourceRef.current) {
      try {
        currentAudioSourceRef.current.stop();
      } catch {
        // Ignore already stopped
      }
      currentAudioSourceRef.current = null;
    }
    if (currentAudioElRef.current) {
      currentAudioElRef.current.pause();
      currentAudioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    if (!isListeningRef.current) {
      stopVisualizerLoop();
    }
  }, [stopVisualizerLoop]);

  const stopListening = useCallback(
    (action: DictationAction = 'send') => {
      pendingActionRef.current = action;
      setIsListening(false);
      stopTimer();

      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          cleanupMicStream();
          stopVisualizerLoop();
        }
      } else {
        cleanupMicStream();
        if (!isSpeaking) stopVisualizerLoop();
      }
    },
    [cleanupMicStream, isSpeaking, stopTimer, stopVisualizerLoop],
  );

  const startListening = useCallback(
    async (defaultStopAction: 'insert' | 'send' = 'send') => {
      if (isListeningRef.current) {
        stopListening(defaultStopAction);
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        onError('Microphone capture is not supported in this browser.');
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        onError('Audio recording is not supported in this browser.');
        return;
      }

      stopSpeaking();
      pendingActionRef.current = defaultStopAction;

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
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Please allow mic access in your browser settings.'
            : 'Unable to access your microphone. Please check if another app is using it.';
        onError(msg);
        return;
      }

      mediaStreamRef.current = stream;

      try {
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = audioCtxRef.current ?? new AudioContextClass();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.75;
          source.connect(analyser);
          startVisualizerLoop(analyser);
        }
      } catch {
        // Visualizer optional; recording still proceeds
      }

      const preferredMime = pickSupportedRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      const chunks: BlobPart[] = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        setIsListening(false);
        stopTimer();
        cleanupMicStream();
        stopVisualizerLoop();
        onError('Microphone recording encountered an error.');
      };

      recorder.onstop = async () => {
        const action = pendingActionRef.current;
        cleanupMicStream();
        stopVisualizerLoop();
        stopTimer();
        setIsListening(false);

        if (action === 'cancel') {
          return;
        }

        const recordedType = recorder.mimeType || preferredMime || 'audio/webm';
        const cleanMime = recordedType.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(chunks, { type: cleanMime });

        if (blob.size < 250) {
          onError('No speech detected. Hold or speak clearly before stopping.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = typeof reader.result === 'string' ? reader.result : '';
              const commaIdx = result.indexOf(',');
              resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
            };
            reader.onerror = () => reject(new Error('Failed to process audio clip.'));
            reader.readAsDataURL(blob);
          });

          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: cleanMime,
              languageMode,
            }),
          });

          const data = (await res.json()) as { transcript?: string; error?: string };
          if (!res.ok) {
            throw new Error(data.error || 'Could not transcribe audio.');
          }

          const transcript = (data.transcript ?? '').trim();
          if (!transcript) {
            onError('Could not catch any words. Please try speaking again.');
            return;
          }

          onTranscriptReady(transcript, action);
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);

      setIsListening(true);
      recorder.start(200);
    },
    [
      cleanupMicStream,
      languageMode,
      onError,
      onTranscriptReady,
      startVisualizerLoop,
      stopListening,
      stopSpeaking,
      stopTimer,
      stopVisualizerLoop,
    ],
  );

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''));
      utterance.lang = getSpeechLang(languageMode);
      utterance.rate = 1.02;
      utterance.pitch = 0.92;

      let syntheticRaf = 0;
      const pulseSyntheticBars = () => {
        const t = performance.now() * 0.008;
        const bars = Array.from({ length: 24 }, (_, idx) =>
          Math.max(0.15, Math.abs(Math.sin(t + idx * 0.5)) * 0.72),
        );
        setFrequencyBars(bars);
        setAudioLevel(0.45);
        syntheticRaf = requestAnimationFrame(pulseSyntheticBars);
      };

      utterance.onstart = () => {
        setIsSpeaking(true);
        syntheticRaf = requestAnimationFrame(pulseSyntheticBars);
      };
      utterance.onend = () => {
        cancelAnimationFrame(syntheticRaf);
        setIsSpeaking(false);
        stopVisualizerLoop();
      };
      utterance.onerror = () => {
        cancelAnimationFrame(syntheticRaf);
        setIsSpeaking(false);
        stopVisualizerLoop();
      };

      window.speechSynthesis.speak(utterance);
    },
    [languageMode, stopVisualizerLoop],
  );

  const speakText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      stopSpeaking();
      setIsSpeaking(true);

      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceName }),
        });

        if (!res.ok) {
          speakWithBrowserFallback(text);
          return;
        }

        const data = (await res.json()) as { audioBase64?: string };
        if (!data.audioBase64) {
          speakWithBrowserFallback(text);
          return;
        }

        const binaryString = atob(data.audioBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

        if (AudioContextClass) {
          const ctx = audioCtxRef.current ?? new AudioContextClass();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }

          const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
          const source = ctx.createBufferSource();
          source.buffer = decoded;

          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          analyser.connect(ctx.destination);

          currentAudioSourceRef.current = source;
          startVisualizerLoop(analyser);

          source.onended = () => {
            if (currentAudioSourceRef.current === source) {
              currentAudioSourceRef.current = null;
              setIsSpeaking(false);
              stopVisualizerLoop();
            }
          };

          source.start(0);
        } else {
          const blob = new Blob([bytes], { type: 'audio/wav' });
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          currentAudioElRef.current = audio;
          audio.onended = () => {
            URL.revokeObjectURL(url);
            setIsSpeaking(false);
            stopVisualizerLoop();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            setIsSpeaking(false);
            stopVisualizerLoop();
          };
          await audio.play();
        }
      } catch {
        speakWithBrowserFallback(text);
      }
    },
    [speakWithBrowserFallback, startVisualizerLoop, stopSpeaking, stopVisualizerLoop, voiceName],
  );

  useEffect(() => {
    return () => {
      stopTimer();
      cleanupMicStream();
      stopSpeaking();
      stopVisualizerLoop();
    };
  }, [cleanupMicStream, stopSpeaking, stopTimer, stopVisualizerLoop]);

  return {
    isListening,
    isSpeaking,
    isTranscribing,
    recordingSeconds,
    audioLevel,
    frequencyBars,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  };
}

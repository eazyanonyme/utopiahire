import { useState, useRef, useCallback, useEffect } from 'react';

export interface VideoRecorderState {
  isRecording: boolean;
  isSupported: boolean;
  audioBlob: Blob | null;
  videoBlob: Blob | null;
  duration: number;
  videoStream: MediaStream | null;
  error: string | null;
}

export interface VideoRecorderControls {
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  playRecording: () => void;
  clearRecording: () => void;
  stopPreview: () => void;
  startPreview: () => Promise<void>;
}

export type VideoRecorderHook = [VideoRecorderState, VideoRecorderControls];

const DEFAULT_VIDEO_CONSTRAINTS: MediaStreamConstraints = {
  audio: true,
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: 'user'
  }
};

/**
 * Hook for recording video and audio from the user's camera and microphone
 * Suitable for video interview applications
 */
export const useVideoRecorder = (
  constraints: MediaStreamConstraints = DEFAULT_VIDEO_CONSTRAINTS
): VideoRecorderHook => {
  const [isRecording, setIsRecording] = useState(false);
  const [isSupported] = useState(() => {
    return (
      typeof window !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );
  });
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [duration, setDuration] = useState(0);
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const videoMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const videoChunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPreview();
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  const stopPreview = useCallback(() => {
    if (videoStream) {
      videoStream.getTracks().forEach(track => track.stop());
      setVideoStream(null);
    }
  }, [videoStream]);

  const startPreview = useCallback(async () => {
    if (!isSupported) {
      setError('Video preview is not supported in this browser');
      return;
    }

    // If stream already exists, don't create a new one
    if (videoStream) {
      return;
    }

    try {
      // Get user media for preview only
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      setVideoStream(stream);
      setError(null);
    } catch (err) {
      console.error('Error accessing camera for preview:', err);
      setError(err instanceof Error ? err.message : 'Failed to access camera');
    }
  }, [isSupported, videoStream, constraints]);

  const startRecording = useCallback(async () => {
    if (!isSupported) {
      setError('Video recording is not supported in this browser');
      return;
    }

    try {
      // Get user media (or reuse existing stream)
      let stream = videoStream;
      if (!stream) {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        setVideoStream(stream);
      }
      setError(null);

      // Separate audio and video tracks
      const audioTracks = stream.getAudioTracks();
      const videoTracks = stream.getVideoTracks();

      // Create audio stream and recorder
      if (audioTracks.length > 0) {
        const audioStream = new MediaStream(audioTracks);
        const audioRecorder = new MediaRecorder(audioStream, {
          mimeType: 'audio/webm'
        });

        audioChunksRef.current = [];
        
        audioRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        audioRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          setAudioBlob(audioBlob);
        };

        audioMediaRecorderRef.current = audioRecorder;
        audioRecorder.start();
      }

      // Create video recorder (with audio)
      const videoRecorder = new MediaRecorder(stream, {
        mimeType: 'video/webm'
      });

      videoChunksRef.current = [];
      
      videoRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          videoChunksRef.current.push(event.data);
        }
      };

      videoRecorder.onstop = () => {
        const videoBlob = new Blob(videoChunksRef.current, { type: 'video/webm' });
        setVideoBlob(videoBlob);
      };

      videoMediaRecorderRef.current = videoRecorder;
      videoRecorder.start();

      // Start duration timer
      startTimeRef.current = Date.now();
      setDuration(0);
      timerRef.current = setInterval(() => {
        setDuration(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 1000);

      setIsRecording(true);
    } catch (err) {
      console.error('Error accessing media devices:', err);
      setError(err instanceof Error ? err.message : 'Failed to access camera/microphone');
      stopPreview();
    }
  }, [isSupported, constraints, stopPreview]);

  const stopRecording = useCallback(() => {
    if (audioMediaRecorderRef.current && audioMediaRecorderRef.current.state !== 'inactive') {
      audioMediaRecorderRef.current.stop();
    }
    
    if (videoMediaRecorderRef.current && videoMediaRecorderRef.current.state !== 'inactive') {
      videoMediaRecorderRef.current.stop();
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setIsRecording(false);
    
    // Keep the video stream for preview, but stop tracks after a delay
    setTimeout(() => {
      stopPreview();
    }, 1000);
  }, [stopPreview]);

  const playRecording = useCallback(() => {
    if (videoBlob) {
      const url = URL.createObjectURL(videoBlob);
      const video = document.createElement('video');
      video.src = url;
      video.controls = true;
      video.autoplay = true;
      
      // Open in new window or modal
      const previewWindow = window.open('', '_blank');
      if (previewWindow) {
        previewWindow.document.write('<html><head><title>Recording Preview</title></head><body>');
        previewWindow.document.write('<div style="display: flex; justify-content: center; align-items: center; height: 100vh; background: #000;">');
        previewWindow.document.body.appendChild(video);
        previewWindow.document.write('</div></body></html>');
      }
    }
  }, [videoBlob]);

  const clearRecording = useCallback(() => {
    setAudioBlob(null);
    setVideoBlob(null);
    setDuration(0);
    audioChunksRef.current = [];
    videoChunksRef.current = [];
  }, []);

  const state: VideoRecorderState = {
    isRecording,
    isSupported,
    audioBlob,
    videoBlob,
    duration,
    videoStream,
    error
  };

  const controls: VideoRecorderControls = {
    startRecording,
    stopRecording,
    playRecording,
    clearRecording,
    stopPreview,
    startPreview
  };

  return [state, controls];
};

// Helper function to convert Blob to base64
export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      // Remove the data:audio/webm;base64, prefix
      const base64 = base64String.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

// Helper function to format duration
export const formatDuration = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

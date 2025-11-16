import { useEffect, useRef, useState, useCallback } from 'react';
import * as blazeface from '@tensorflow-models/blazeface';
import '@tensorflow/tfjs-backend-webgl';
import '@tensorflow/tfjs-backend-cpu';
import * as tf from '@tensorflow/tfjs';

interface FaceDetectionResult {
  faceDetected: boolean;
  isLoading: boolean;
  error: string | null;
  faceCount: number;
  confidence: number;
}

export const useFaceDetection = (
  videoRef: React.RefObject<HTMLVideoElement>,
  enabled: boolean = false
): FaceDetectionResult => {
  const [faceDetected, setFaceDetected] = useState<boolean>(false);
  const [faceCount, setFaceCount] = useState<number>(0);
  const [confidence, setConfidence] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const modelRef = useRef<blazeface.BlazeFaceModel | null>(null);
  const detectionIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const isDetectingRef = useRef<boolean>(false);
  const consecutiveDetectionsRef = useRef<number>(0);
  const consecutiveNoDetectionsRef = useRef<number>(0);

  // Load the BlazeFace model with optimized backend
  useEffect(() => {
    if (!enabled) return;

    const loadModel = async () => {
      try {
        setIsLoading(true);
        setError(null);
        console.log('Loading BlazeFace model...');
        
        // Set backend to WebGL for better performance, fallback to CPU
        try {
          await tf.setBackend('webgl');
          await tf.ready();
          console.log('TensorFlow.js backend: WebGL');
        } catch (e) {
          console.warn('WebGL not available, using CPU backend');
          await tf.setBackend('cpu');
          await tf.ready();
        }
        
        const model = await blazeface.load();
        modelRef.current = model;
        
        console.log('BlazeFace model loaded successfully');
        setIsLoading(false);
      } catch (err) {
        console.error('Failed to load BlazeFace model:', err);
        setError('Failed to load face detection model. Please refresh the page.');
        setIsLoading(false);
      }
    };

    loadModel();

    return () => {
      // Cleanup: dispose model when unmounting
      if (modelRef.current) {
        console.log('Disposing BlazeFace model...');
        modelRef.current = null;
      }
    };
  }, [enabled]);

  // Detect faces in the video stream with smoothing
  const detectFace = useCallback(async () => {
    if (
      !videoRef.current ||
      !modelRef.current ||
      isDetectingRef.current ||
      videoRef.current.readyState !== 4 ||
      videoRef.current.paused
    ) {
      return;
    }

    try {
      isDetectingRef.current = true;
      
      // Detect faces in the video element with returnTensors=false for better performance
      const predictions = await modelRef.current.estimateFaces(videoRef.current, false);
      
      const detectedFaceCount = predictions.length;
      const hasFace = detectedFaceCount > 0;
      
      // Calculate average confidence if faces detected
      let avgConfidence = 0;
      if (hasFace && predictions[0]) {
        const scores = predictions.map((pred: any) => 
          pred.probability ? pred.probability[0] : 0.5
        );
        avgConfidence = scores.reduce((a: number, b: number) => a + b, 0) / scores.length;
      }
      
      // Smooth detection with consecutive frame counting (reduce false positives/negatives)
      if (hasFace) {
        consecutiveDetectionsRef.current++;
        consecutiveNoDetectionsRef.current = 0;
        
        // Require 2 consecutive detections to confirm face
        if (consecutiveDetectionsRef.current >= 2) {
          setFaceDetected(true);
          setFaceCount(detectedFaceCount);
          setConfidence(Math.round(avgConfidence * 100));
        }
      } else {
        consecutiveNoDetectionsRef.current++;
        consecutiveDetectionsRef.current = 0;
        
        // Require 3 consecutive no-detections to confirm no face
        if (consecutiveNoDetectionsRef.current >= 3) {
          setFaceDetected(false);
          setFaceCount(0);
          setConfidence(0);
        }
      }
    } catch (err) {
      console.error('Face detection error:', err);
      // Don't set error state for individual detection failures
      // Reset consecutive counters on error
      consecutiveDetectionsRef.current = 0;
      consecutiveNoDetectionsRef.current = 0;
    } finally {
      isDetectingRef.current = false;
    }
  }, [videoRef]);

  // Start/stop face detection interval
  useEffect(() => {
    if (!enabled || !modelRef.current || isLoading) {
      // Clear interval if disabled or model not ready
      if (detectionIntervalRef.current) {
        clearInterval(detectionIntervalRef.current);
        detectionIntervalRef.current = null;
      }
      // Reset state
      setFaceDetected(false);
      setFaceCount(0);
      setConfidence(0);
      consecutiveDetectionsRef.current = 0;
      consecutiveNoDetectionsRef.current = 0;
      return;
    }

    // Start detection interval (check every 300ms for better responsiveness)
    console.log('Starting face detection interval...');
    detectionIntervalRef.current = setInterval(detectFace, 300);

    // Cleanup on unmount or when disabled
    return () => {
      if (detectionIntervalRef.current) {
        clearInterval(detectionIntervalRef.current);
        detectionIntervalRef.current = null;
      }
      // Reset counters
      consecutiveDetectionsRef.current = 0;
      consecutiveNoDetectionsRef.current = 0;
    };
  }, [enabled, isLoading, detectFace]);

  return {
    faceDetected,
    faceCount,
    confidence,
    isLoading,
    error,
  };
};

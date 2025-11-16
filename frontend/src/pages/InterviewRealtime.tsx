import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from '@/hooks/use-toast';
import { 
  useStartVideoSession, 
  useProcessVideoResponse, 
  useAnalyzeVideoAndNext, 
  useTextToSpeechVideo,
  useGenerateProfile 
} from '@/hooks/useApiHooks';
import { useFaceDetection } from '@/hooks/useFaceDetection';
import { LoadingCard } from '@/components/LoadingSpinner';
import { 
  Video, 
  VideoOff, 
  Mic, 
  MicOff, 
  Play, 
  Volume2, 
  Camera, 
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Target,
  AlertCircle
} from 'lucide-react';

interface InterviewQuestion {
  question: string;
  type?: string;
  competencies?: string[];
  difficulty?: number;
  suggested_time?: number;
  looking_for?: string;
}

interface InterviewSession {
  session_id: string;
  questions: InterviewQuestion[];
  current_question_index: number;
  total_questions: number;
  responses: Array<{
    question: string;
    response_text: string;
    analysis?: any;
  }>;
}

const InterviewRealtime: React.FC = () => {
  // Configuration state
  const [jobDescription, setJobDescription] = useState<string>('');
  const [interviewType] = useState<string>('mixed'); // Fixed to 'mixed'
  const [numQuestions] = useState<number>(2); // Fixed to 2 questions
  
  // Interview session state
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);
  const [isInterviewActive, setIsInterviewActive] = useState<boolean>(false);
  
  // Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingTime, setRecordingTime] = useState<number>(0);
  const [isCameraReady, setIsCameraReady] = useState<boolean>(false);
  
  // Real-time feedback state
  const [currentAnalysis, setCurrentAnalysis] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [profileSummary, setProfileSummary] = useState<any>(null);
  
  // Audio/Video refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef<InterviewSession | null>(null);

  // API hooks
  const { mutateAsync: startVideoSession, isPending: isStarting } = useStartVideoSession();
  const { mutateAsync: processVideoResponse } = useProcessVideoResponse();
  const { mutateAsync: analyzeVideoAndNext } = useAnalyzeVideoAndNext();
  const { mutateAsync: textToSpeech } = useTextToSpeechVideo();
  const { mutateAsync: generateProfile, isPending: isProfiling } = useGenerateProfile();

  // Face detection hook
  const { faceDetected, faceCount, confidence, isLoading: isFaceDetectionLoading, error: faceDetectionError } = 
    useFaceDetection(videoRef, isCameraReady && !isRecording);

  // Initialize camera when interview becomes active
  useEffect(() => {
    if (isInterviewActive && !isCameraReady) {
      initializeCamera();
    }
    
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, [isInterviewActive]);

  // Recording timer
  useEffect(() => {
    if (isRecording) {
      recordingTimerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } else {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setRecordingTime(0);
    }
    
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    };
  }, [isRecording]);

  const initializeCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720 },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100,
        },
      });
      
      mediaStreamRef.current = stream;
      
      // Log stream details for debugging
      const audioTracks = stream.getAudioTracks();
      const videoTracks = stream.getVideoTracks();
      console.log('🎥 Camera initialized:', {
        audioTracks: audioTracks.length,
        videoTracks: videoTracks.length,
        audioEnabled: audioTracks[0]?.enabled,
        audioLabel: audioTracks[0]?.label,
        videoEnabled: videoTracks[0]?.enabled,
      });
      
      if (audioTracks.length === 0) {
        throw new Error('No audio track available');
      }
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      
      setIsCameraReady(true);
      toast({
        title: "Camera ready",
        description: "Your camera and microphone are active.",
      });
    } catch (error) {
      console.error('❌ Camera initialization error:', error);
      toast({
        title: "Camera error",
        description: "Could not access camera/microphone. Please check permissions.",
        variant: "destructive",
      });
    }
  };

  const startInterview = async () => {
    if (!jobDescription.trim()) {
      toast({ 
        title: 'Job description required', 
        description: 'Please describe the role to tailor questions.', 
        variant: 'destructive' 
      });
      return;
    }

    try {
      const res = await startVideoSession({
        job_description: jobDescription,
        interview_type: interviewType,
        num_questions: numQuestions,
      });

      const newSession: InterviewSession = {
        session_id: res.session_id,
        questions: res.questions || [],
        current_question_index: 0,
        total_questions: res.total_questions,
        responses: [],
      };

      setSession(newSession);
      sessionRef.current = newSession; // Keep ref in sync
      setCurrentQuestionIndex(0);
      setIsInterviewActive(true);
      setProfileSummary(null);
      setCurrentAnalysis(null);

      toast({
        title: 'Interview started!',
        description: `Get ready! ${res.total_questions} questions prepared.`,
      });

      // Auto-play first question after 2 seconds
      setTimeout(() => {
        playCurrentQuestion(newSession.questions[0]);
      }, 2000);
    } catch (error) {
      console.error('Start interview error:', error);
      toast({
        title: 'Failed to start',
        description: 'Could not start the interview. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const playCurrentQuestion = async (question: InterviewQuestion) => {
    if (!question) return;

    try {
      const res = await textToSpeech({ text: question.question });
      
      if (res.success && res.audio_data) {
        // Stop any currently playing audio
        if (audioElementRef.current) {
          audioElementRef.current.pause();
          audioElementRef.current = null;
        }

        // Create and play new audio
        const audio = new Audio(`data:audio/mp3;base64,${res.audio_data}`);
        audioElementRef.current = audio;
        
        audio.onended = () => {
          // Auto-start recording after question finishes
          setTimeout(() => {
            startRecording();
          }, 1000);
        };
        
        audio.onerror = () => {
          toast({
            title: 'Audio playback failed',
            description: 'Could not play question audio.',
            variant: 'destructive',
          });
          // Still allow recording even if audio fails
          setTimeout(() => {
            startRecording();
          }, 1000);
        };
        
        await audio.play();
      }
    } catch (error) {
      console.error('Text-to-speech error:', error);
      toast({
        title: 'TTS failed',
        description: 'Could not read question aloud. You can still answer!',
        variant: 'destructive',
      });
      // Allow manual recording start
    }
  };

  const startRecording = () => {
    if (!mediaStreamRef.current || isRecording) {
      console.log('Cannot start recording:', { 
        hasStream: !!mediaStreamRef.current, 
        isRecording 
      });
      return;
    }

    // Check for face detection before starting
    if (!faceDetected) {
      console.log('❌ No face detected - cannot start recording');
      toast({
        title: 'Face not detected',
        description: 'Please show your face to the camera before starting the interview.',
        variant: 'destructive',
      });
      return;
    }

    try {
      audioChunksRef.current = [];
      
      // Extract AUDIO ONLY from the stream (ignore video)
      const audioTracks = mediaStreamRef.current.getAudioTracks();
      if (audioTracks.length === 0) {
        throw new Error('No audio track available');
      }
      
      // Create audio-only stream
      const audioOnlyStream = new MediaStream(audioTracks);
      console.log('🎵 Created audio-only stream with', audioTracks.length, 'track(s)');
      
      // Try to create MediaRecorder with audio-only stream
      let mediaRecorder: MediaRecorder;
      let mimeType = '';
      
      try {
        // First attempt: Let browser choose the best format (no options)
        mediaRecorder = new MediaRecorder(audioOnlyStream);
        mimeType = mediaRecorder.mimeType || 'default';
        console.log('✅ Using browser default MIME type:', mimeType);
      } catch (err) {
        console.log('Default MediaRecorder failed, trying specific MIME types...');
        
        // Fallback: Try specific AUDIO MIME types
        const mimeTypes = [
          'audio/webm',
          'audio/webm;codecs=opus',
          'audio/ogg;codecs=opus',
          'audio/mp4',
          '' // Empty string as last resort
        ];
        
        let created = false;
        for (const testMimeType of mimeTypes) {
          try {
            const options = testMimeType ? { mimeType: testMimeType } : {};
            mediaRecorder = new MediaRecorder(audioOnlyStream, options);
            mimeType = testMimeType || 'fallback';
            console.log('✅ Using MIME type:', mimeType);
            created = true;
            break;
          } catch (e) {
            console.log('❌ MIME type failed:', testMimeType, e);
            continue;
          }
        }
        
        if (!created) {
          throw new Error('No supported audio format found for MediaRecorder');
        }
      }

      let dataReceivedCount = 0;
      
      mediaRecorder!.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          dataReceivedCount++;
          console.log(`📊 Data chunk #${dataReceivedCount}:`, event.data.size, 'bytes', 'Type:', event.data.type);
          audioChunksRef.current.push(event.data);
        } else {
          console.warn('⚠️ Data available but size is 0 or data is null');
        }
      };

      mediaRecorder!.onstop = async () => {
        console.log('⏹️ Recording stopped. Data chunks received:', dataReceivedCount);
        console.log('⏹️ Audio chunks in ref:', audioChunksRef.current.length);
        
        // Small delay to ensure all data is flushed
        setTimeout(async () => {
          console.log('⏹️ After delay - Audio chunks:', audioChunksRef.current.length);
          await handleRecordingComplete();
        }, 200);
      };
      
      mediaRecorder!.onerror = (event: any) => {
        console.error('🔴 MediaRecorder error:', event);
        toast({
          title: 'Recording error',
          description: 'An error occurred during recording.',
          variant: 'destructive',
        });
      };

      mediaRecorderRef.current = mediaRecorder!;
      // Don't specify timeslice - let browser decide when to dispatch data
      // This creates more complete/valid WebM files
      mediaRecorder!.start();
      setIsRecording(true);
      
      console.log('🎤 Recording started successfully with MIME type:', mimeType);
      toast({
        title: "Recording started",
        description: "Answer the question now. Click 'Stop Recording' when finished.",
      });
    } catch (error) {
      console.error('❌ Recording start error:', error);
      toast({
        title: 'Recording failed',
        description: `Could not start recording: ${error}`,
        variant: 'destructive',
      });
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      console.log('⏸️ Stopping recording...');
      console.log('⏸️ MediaRecorder state before stop:', mediaRecorderRef.current.state);
      
      // Request final data before stopping
      if (mediaRecorderRef.current.state === 'recording') {
        // Request any pending data
        mediaRecorderRef.current.requestData();
      }
      
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      console.log('⏸️ Stop called. Waiting for onstop event...');
    }
  };

  const handleRecordingComplete = async () => {
    console.log('handleRecordingComplete called');
    console.log('Audio chunks:', audioChunksRef.current.length);
    
    // Use sessionRef instead of session state to avoid stale closure
    const currentSession = sessionRef.current;
    console.log('Session from ref:', currentSession?.session_id);
    
    if (audioChunksRef.current.length === 0) {
      console.error('No audio chunks recorded');
      toast({
        title: 'No audio recorded',
        description: 'Please try recording again.',
        variant: 'destructive',
      });
      return;
    }
    
    if (!currentSession) {
      console.error('No session found in ref');
      return;
    }

    setIsAnalyzing(true);
    
    try {
      // Use the same MIME type as the MediaRecorder
      const mimeType = mediaRecorderRef.current?.mimeType || 'audio/webm';
      console.log('Creating blob with MIME type:', mimeType);
      
      const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
      console.log('Audio blob size:', audioBlob.size, 'bytes');
      console.log('Audio blob type:', audioBlob.type);
      
      if (audioBlob.size === 0) {
        throw new Error('Audio blob is empty');
      }
      
      // Validate WebM header
      const firstBytes = await audioBlob.slice(0, 20).arrayBuffer();
      const bytes = new Uint8Array(firstBytes);
      const hexBytes = Array.from(bytes.slice(0, 20)).map(b => b.toString(16).padStart(2, '0')).join(' ');
      console.log('First 20 bytes:', hexBytes);
      
      // WebM files should start with: 1A 45 DF A3 (EBML header)
      if (bytes.length >= 4) {
        const isWebM = bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3;
        console.log('Valid WebM header:', isWebM);
        
        if (!isWebM) {
          console.warn('⚠️ WARNING: Audio blob does not have valid WebM header!');
          console.warn('Expected: 1a 45 df a3, Got:', Array.from(bytes.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join(' '));
        }
      }
      
      // Convert to base64
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      
      reader.onloadend = async () => {
        try {
          console.log('FileReader result type:', typeof reader.result);
          console.log('FileReader result length:', reader.result?.toString().length);
          console.log('FileReader result preview:', reader.result?.toString().substring(0, 100));
          
          const resultString = reader.result?.toString();
          if (!resultString) {
            throw new Error('FileReader result is empty');
          }
          
          // Data URL format: data:audio/webm;base64,<base64data>
          const parts = resultString.split(',');
          console.log('Data URL parts:', parts.length, 'First part:', parts[0]);
          
          const base64Audio = parts[1];
          
          if (!base64Audio || base64Audio.length < 100) {
            throw new Error(`Invalid base64 audio - length: ${base64Audio?.length || 0}`);
          }
          
          console.log('✅ Base64 audio length:', base64Audio.length, 'characters');

          const currentQuestion = currentSession.questions[currentQuestionIndex];
          console.log('Processing question:', currentQuestionIndex, currentQuestion.question);

          // Process audio (speech-to-text)
          console.log('Calling processVideoResponse API...');
          const transcriptionRes = await processVideoResponse({
            session_id: currentSession.session_id,
            audio_data: base64Audio,
            question_index: currentQuestionIndex,
          });
          
          console.log('Transcription response:', transcriptionRes);

          if (!transcriptionRes.success || !transcriptionRes.transcribed_text) {
            throw new Error('Transcription failed: ' + JSON.stringify(transcriptionRes));
          }

          const transcribedText = transcriptionRes.transcribed_text;
          console.log('Transcribed text:', transcribedText);

          // Analyze response
          console.log('Calling analyzeVideoAndNext API...');
          const analysisRes = await analyzeVideoAndNext({
            session_id: currentSession.session_id,
            question_index: currentQuestionIndex,
            transcription: transcribedText,
          });
          
          console.log('Analysis response:', analysisRes);

          const analysis = analysisRes.analysis;
          setCurrentAnalysis(analysis);

          // Update session with response
          const updatedSession = { ...currentSession };
          updatedSession.responses.push({
            question: currentQuestion.question,
            response_text: transcribedText,
            analysis: analysis,
          });
          setSession(updatedSession);
          sessionRef.current = updatedSession; // Keep ref in sync

          // Show immediate feedback with pass/fail
          const score = analysis.overall_score || 0;
          const isPassing = score >= 5;
          const result = isPassing ? 'PASS ✅' : 'FAIL ❌';
          
          console.log('✅ Analysis set, displaying feedback card...');
          console.log('Analysis data:', { score, isPassing, strengths: analysis.strengths, weaknesses: analysis.weaknesses });
          
          // CRITICAL: Set isAnalyzing to false so the analysis card can display
          setIsAnalyzing(false);
          
          toast({
            title: `${result} - Score: ${score}/10`,
            description: isPassing 
              ? 'Great answer! Moving to next question...' 
              : 'Consider improving your response. Moving to next question...',
            variant: isPassing ? 'default' : 'destructive',
          });

          // Auto-advance after showing feedback (5 seconds to read strengths/weaknesses)
          setTimeout(() => {
            advanceToNextQuestion(updatedSession);
          }, 5000);
        } catch (innerError) {
          console.error('Inner processing error:', innerError);
          throw innerError;
        }
      };
      
      reader.onerror = (error) => {
        console.error('FileReader error:', error);
        throw new Error('Failed to read audio file');
      };
    } catch (error) {
      console.error('Recording processing error:', error);
      toast({
        title: 'Processing failed',
        description: `Could not analyze your response: ${error}`,
        variant: 'destructive',
      });
      setIsAnalyzing(false);
    }
  };

  const advanceToNextQuestion = async (updatedSession: InterviewSession) => {
    setIsAnalyzing(false);
    setCurrentAnalysis(null);

    if (currentQuestionIndex >= updatedSession.total_questions - 1) {
      // Interview complete
      await completeInterview(updatedSession);
    } else {
      // Move to next question
      const nextIndex = currentQuestionIndex + 1;
      setCurrentQuestionIndex(nextIndex);
      
      toast({
        title: "Next question",
        description: `Moving to question ${nextIndex + 1} of ${updatedSession.total_questions}`,
      });

      // Auto-play next question after 2 seconds
      setTimeout(() => {
        playCurrentQuestion(updatedSession.questions[nextIndex]);
      }, 2000);
    }
  };

  const completeInterview = async (finalSession: InterviewSession) => {
    try {
      // Stop any playing audio immediately
      if (audioElementRef.current) {
        audioElementRef.current.pause();
        audioElementRef.current.currentTime = 0;
        audioElementRef.current = null;
      }

      // Calculate average score from all responses
      const scores = finalSession.responses
        .map(r => r.analysis?.overall_score || 0)
        .filter(s => s > 0);
      
      const averageScore = scores.length > 0 
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) 
        : 0;
      
      const finalPassed = averageScore >= 5;

      // Collect all strengths and weaknesses
      const allStrengths: string[] = [];
      const allWeaknesses: string[] = [];
      
      finalSession.responses.forEach(r => {
        if (r.analysis?.strengths) {
          allStrengths.push(...r.analysis.strengths);
        }
        if (r.analysis?.weaknesses) {
          allWeaknesses.push(...r.analysis.weaknesses);
        }
      });

      // Create simple summary profile
      const profile = {
        overall_score: averageScore,
        final_result: finalPassed ? 'PASS' : 'FAIL',
        strengths: [...new Set(allStrengths)].slice(0, 5), // Unique top 5
        weaknesses: [...new Set(allWeaknesses)].slice(0, 5), // Unique top 5
        responses: finalSession.responses
      };

      setProfileSummary(profile);
      setIsInterviewActive(false);
      
      // Stop camera
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
      }
      setIsCameraReady(false);

      // Show final result toast
      toast({
        title: finalPassed ? '🎉 Interview Complete - PASSED!' : '❌ Interview Complete - Failed',
        description: `Average Score: ${averageScore}/10. ${finalPassed ? 'Great job!' : 'Keep practicing!'}`,
        variant: finalPassed ? 'default' : 'destructive',
      });
    } catch (error) {
      console.error('Profile generation error:', error);
      toast({
        title: 'Interview completion error',
        description: 'Could not generate final summary.',
        variant: 'destructive',
      });
    }
  };

  const endInterview = () => {
    // Stop camera
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    
    // Stop any playing audio immediately
    if (audioElementRef.current) {
      audioElementRef.current.pause();
      audioElementRef.current.currentTime = 0; // Reset to beginning
      audioElementRef.current = null;
    }
    
    // Reset all states
    setSession(null);
    setIsInterviewActive(false);
    setIsCameraReady(false);
    setIsRecording(false);
    setCurrentQuestionIndex(0);
    setCurrentAnalysis(null);
  };

  const currentQuestion = session?.questions[currentQuestionIndex];
  const progress = session ? ((currentQuestionIndex + 1) / session.total_questions) * 100 : 0;

  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl">
      {/* Header */}
      <div className="text-center mb-8">
        <div className="flex justify-center mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground">
            <Video className="h-7 w-7" />
          </div>
        </div>
        <h1 className="text-3xl font-bold mb-2">Real-Time AI Interview</h1>
        <p className="text-xl text-muted-foreground">
          Live interactive interview with instant AI feedback
        </p>
      </div>

      {!isInterviewActive ? (
        <>
          {/* Configuration */}
          <Card className="mb-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-5 w-5" /> Configure Interview
              </CardTitle>
              <CardDescription>
                Set up your real-time interview session
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4 max-w-2xl mx-auto">
                <div className="space-y-2">
                  <Label htmlFor="jd">Job Description</Label>
                  <Textarea
                    id="jd"
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    className="min-h-[150px]"
                    placeholder="Example: Senior React Developer with 5+ years experience in building scalable web applications. Strong knowledge of TypeScript, Redux, and modern React patterns..."
                    disabled={isInterviewActive}
                  />
                  <p className="text-xs text-muted-foreground">
                    You'll receive 2 questions based on this job description
                  </p>
                </div>
                <Button
                  onClick={startInterview}
                  disabled={isStarting || !jobDescription.trim()}
                  size="lg"
                  className="w-full"
                  variant="hero"
                >
                  {isStarting ? 'Preparing Interview...' : 'Start Real-Time Interview'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Profile Summary (if completed) */}
          {profileSummary && (
            <Card className="border-2">
              <CardHeader className="text-center pb-4">
                <CardTitle className="flex items-center justify-center gap-3 text-2xl">
                  <Target className="h-6 w-6" /> 
                  Final Interview Results
                </CardTitle>
                <CardDescription>Your complete performance summary</CardDescription>
              </CardHeader>
              <CardContent>
                {isProfiling ? (
                  <LoadingCard message="Calculating final results..." />
                ) : (
                  <div className="space-y-6">
                    {/* Final Score and Result */}
                    <div className="text-center py-6 bg-muted/30 rounded-lg border">
                      <div className="text-sm text-muted-foreground mb-2">Average Score</div>
                      <div className="text-5xl font-bold mb-3">
                        {profileSummary.overall_score || 0}/10
                      </div>
                      <Badge 
                        variant={(profileSummary.final_result === 'PASS') ? 'default' : 'destructive'}
                        className="text-xl px-6 py-2"
                      >
                        {profileSummary.final_result === 'PASS' ? '✅ PASSED' : '❌ FAILED'}
                      </Badge>
                    </div>

                    {/* Strengths and Weaknesses */}
                    <div className="grid md:grid-cols-2 gap-6">
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-5 w-5 text-green-600" />
                          <h3 className="text-lg font-semibold">Your Strengths</h3>
                        </div>
                        {(profileSummary.strengths || []).length > 0 ? (
                          <ul className="space-y-2">
                            {(profileSummary.strengths || []).map((s: string, i: number) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="text-green-600 mt-1">•</span>
                                <span className="text-sm">{s}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">No strengths identified</p>
                        )}
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="h-5 w-5 text-orange-600" />
                          <h3 className="text-lg font-semibold">Areas to Improve</h3>
                        </div>
                        {(profileSummary.weaknesses || []).length > 0 ? (
                          <ul className="space-y-2">
                            {(profileSummary.weaknesses || []).map((s: string, i: number) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="text-orange-600 mt-1">•</span>
                                <span className="text-sm">{s}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">No weaknesses identified</p>
                        )}
                      </div>
                    </div>

                    {/* Individual Question Scores */}
                    {profileSummary.responses && profileSummary.responses.length > 0 && (
                      <div className="space-y-3 pt-4 border-t">
                        <h3 className="text-lg font-semibold">Question Breakdown</h3>
                        {profileSummary.responses.map((resp: any, idx: number) => (
                          <div key={idx} className="p-4 bg-muted/20 rounded-lg space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-medium">Question {idx + 1}</span>
                              <Badge variant={(resp.analysis?.overall_score || 0) >= 5 ? 'default' : 'destructive'}>
                                {resp.analysis?.overall_score || 0}/10 - {(resp.analysis?.overall_score || 0) >= 5 ? 'PASS' : 'FAIL'}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground italic">"{resp.question}"</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <>
          {/* Active Interview */}
          <Card className="mb-6">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Live Interview Session</CardTitle>
                  <CardDescription>
                    Question {currentQuestionIndex + 1} of {session?.total_questions}
                  </CardDescription>
                </div>
                <Button variant="outline" onClick={endInterview} size="sm">
                  End Interview
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {/* Progress Bar */}
              <div className="mb-6">
                <Progress value={progress} className="h-2" />
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                {/* Video Feed */}
                <div className="space-y-4">
                  <div className="relative rounded-lg overflow-hidden bg-black shadow-lg">
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-80 object-cover"
                    />
                    <div className="absolute top-3 left-3 flex flex-col gap-2">
                      {isCameraReady && (
                        <div className="bg-green-500/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-sm">
                          <Camera className="h-3.5 w-3.5" />
                          Camera Active
                        </div>
                      )}
                      {isRecording && (
                        <div className="bg-red-500/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-sm animate-pulse">
                          <Mic className="h-3.5 w-3.5" />
                          REC {Math.floor(recordingTime / 60)}:{(recordingTime % 60).toString().padStart(2, '0')}
                        </div>
                      )}
                      {isCameraReady && !isRecording && !isFaceDetectionLoading && (
                        <div className={`${faceDetected ? 'bg-green-500/90' : 'bg-orange-500/90'} text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-sm`}>
                          {faceDetected ? '✓' : '⚠'}
                          {faceDetected 
                            ? `Face Detected${faceCount > 1 ? ` (${faceCount})` : ''}${confidence > 0 ? ` - ${confidence}%` : ''}`
                            : 'Position Your Face'
                          }
                        </div>
                      )}
                      {isFaceDetectionLoading && (
                        <div className="bg-gray-500/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-sm">
                          Loading Face Detection...
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Recording Controls */}
                  <div className="space-y-3">
                    <div className="flex gap-3">
                      {!isRecording ? (
                        <Button
                          onClick={startRecording}
                          disabled={!isCameraReady || isAnalyzing || !faceDetected}
                          className="flex-1"
                          variant="destructive"
                          size="lg"
                        >
                          <Mic className="h-5 w-5 mr-2" />
                          {isAnalyzing ? 'Processing...' : !faceDetected ? 'Show Your Face' : 'Start Recording'}
                        </Button>
                      ) : (
                        <Button
                          onClick={stopRecording}
                          className="flex-1"
                          variant="outline"
                          size="lg"
                        >
                          <MicOff className="h-5 w-5 mr-2" />
                          Stop & Submit ({Math.floor(recordingTime / 60)}:{(recordingTime % 60).toString().padStart(2, '0')})
                        </Button>
                      )}
                      <Button
                        onClick={() => currentQuestion && playCurrentQuestion(currentQuestion)}
                        variant="outline"
                        size="lg"
                        disabled={isRecording || isAnalyzing}
                        title="Replay question"
                      >
                        <Volume2 className="h-5 w-5" />
                      </Button>
                    </div>
                    
                    {!isCameraReady && (
                      <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          Waiting for camera to initialize... Please allow camera and microphone permissions.
                        </AlertDescription>
                      </Alert>
                    )}
                    
                    {isCameraReady && !faceDetected && !isRecording && !isFaceDetectionLoading && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          <strong>Please show your face to the camera.</strong> Face detection is required to start recording.
                        </AlertDescription>
                      </Alert>
                    )}

                    {faceDetectionError && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          Face detection error: {faceDetectionError}. Recording may still be available.
                        </AlertDescription>
                      </Alert>
                    )}
                    
                    {isAnalyzing && (
                      <Alert>
                        <AlertDescription className="flex items-center gap-2">
                          <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full"></div>
                          Transcribing your response and analyzing...
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>
                </div>

                {/* Question & Feedback */}
                <div className="space-y-4">
                  {currentQuestion && (
                    <div className="p-6 border rounded-lg bg-card-hover space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                          <span className="text-sm font-bold text-primary">
                            {currentQuestionIndex + 1}
                          </span>
                        </div>
                        <div className="flex-1">
                          <h3 className="font-semibold text-lg mb-2">
                            {currentQuestion.question}
                          </h3>
                          <div className="flex items-center gap-2 flex-wrap">
                            {currentQuestion.type && (
                              <Badge variant="secondary">{currentQuestion.type}</Badge>
                            )}
                            {currentQuestion.difficulty && (
                              <Badge variant={currentQuestion.difficulty > 3 ? 'destructive' : 'default'}>
                                Difficulty: {currentQuestion.difficulty}/5
                              </Badge>
                            )}
                            {currentQuestion.suggested_time && (
                              <Badge variant="outline">
                                ~{currentQuestion.suggested_time} min
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      {currentQuestion.looking_for && (
                        <Alert>
                          <AlertCircle className="h-4 w-4" />
                          <AlertDescription>
                            <strong>Looking for:</strong> {currentQuestion.looking_for}
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  )}

                  {/* Real-time Feedback */}
                  {isAnalyzing && (
                    <div className="p-6 border rounded-lg bg-blue-50 dark:bg-blue-950/20">
                      <LoadingCard message="Analyzing your response..." />
                    </div>
                  )}

                  {currentAnalysis && !isAnalyzing && (() => {
                    const score = currentAnalysis.overall_score || 0;
                    const isPassing = score >= 5;
                    const bgColor = isPassing ? 'bg-green-50 dark:bg-green-950/20' : 'bg-red-50 dark:bg-red-950/20';
                    const textColor = isPassing ? 'text-green-600' : 'text-red-600';
                    const iconColor = isPassing ? 'text-green-600' : 'text-red-600';
                    
                    return (
                      <div className={`p-6 border rounded-lg ${bgColor} space-y-4`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className={`h-5 w-5 ${iconColor}`} />
                            <h4 className="font-semibold">Response Analyzed</h4>
                          </div>
                          <Badge variant={isPassing ? 'default' : 'destructive'} className="text-lg px-3 py-1">
                            {isPassing ? 'PASS ✅' : 'FAIL ❌'}
                          </Badge>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="text-xs text-muted-foreground mb-1">Score</div>
                            <div className={`text-2xl font-bold ${textColor}`}>
                              {score}/10
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground mb-1">Confidence</div>
                            <Badge variant="secondary">
                              {currentAnalysis.estimated_confidence || 'medium'}
                            </Badge>
                          </div>
                        </div>

                        {/* Strengths and Weaknesses */}
                        <div className="grid md:grid-cols-2 gap-4 pt-2">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="h-4 w-4 text-green-600" />
                              <span className="text-sm font-semibold">Strengths</span>
                            </div>
                            {currentAnalysis.strengths && currentAnalysis.strengths.length > 0 ? (
                              <ul className="space-y-1">
                                {currentAnalysis.strengths.map((strength: string, idx: number) => (
                                  <li key={idx} className="text-sm flex items-start gap-1">
                                    <span className="text-green-600">•</span>
                                    <span>{strength}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground italic">No specific strengths noted</p>
                            )}
                          </div>
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <AlertCircle className="h-4 w-4 text-orange-600" />
                              <span className="text-sm font-semibold">Weaknesses</span>
                            </div>
                            {currentAnalysis.weaknesses && currentAnalysis.weaknesses.length > 0 ? (
                              <ul className="space-y-1">
                                {currentAnalysis.weaknesses.map((weakness: string, idx: number) => (
                                  <li key={idx} className="text-sm flex items-start gap-1">
                                    <span className="text-orange-600">•</span>
                                    <span>{weakness}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground italic">No specific weaknesses noted</p>
                            )}
                          </div>
                        </div>

                        {currentAnalysis.specific_feedback && (
                          <div className="pt-2 border-t">
                            <p className="text-sm text-muted-foreground">
                              <span className="font-semibold">Feedback: </span>
                              {currentAnalysis.specific_feedback}
                            </p>
                          </div>
                        )}

                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <ArrowRight className="h-4 w-4" />
                          Moving to next question...
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default InterviewRealtime;

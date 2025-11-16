import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { toast } from '@/hooks/use-toast';
import { 
  useStartVideoSession, 
  useProcessVideoResponse, 
  useAnalyzeVideoAndNext, 
  useTextToSpeechVideo,
  useGenerateProfile 
} from '@/hooks/useApiHooks';
import { useCareerInsights } from '@/hooks/useCareerInsights';
import { useVideoRecorder, blobToBase64, formatDuration } from '@/hooks/useVideoRecorder';
import { LoadingCard } from '@/components/LoadingSpinner';
import { MessageSquare, Sparkles, Lightbulb, Target, Video, VideoOff, Play, Volume2, VolumeX, RotateCcw, Camera, Zap } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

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

const INTERVIEW_TYPES = ['technical', 'behavioral', 'mixed'];

const Interview: React.FC = () => {
  const navigate = useNavigate();
  
  // Configuration state
  const [jobDescription, setJobDescription] = useState<string>('Senior React developer for fintech dashboard; focus on performance, accessibility, testing.');
  const [interviewType, setInterviewType] = useState<string>('mixed');
  const [numQuestions, setNumQuestions] = useState<number>(6);
  
  // Video session state
  const [videoSession, setVideoSession] = useState<InterviewSession | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);
  const [isQuestionPlaying, setIsQuestionPlaying] = useState<boolean>(false);
  const [profileSummary, setProfileSummary] = useState<any>(null);

  // Video recorder hook
  const [recorderState, recorderControls] = useVideoRecorder();
  
  // Video preview ref
  const videoPreviewRef = useRef<HTMLVideoElement>(null);

  const { stashInterviewInsight } = useCareerInsights();

  // API hooks
  const { mutate: startVideoSession, isPending: isStarting } = useStartVideoSession();
  const { mutate: processVideoResponse, isPending: isProcessing } = useProcessVideoResponse();
  const { mutate: analyzeVideoAndNext, isPending: isAnalyzing } = useAnalyzeVideoAndNext();
  const { mutate: textToSpeech, isPending: isSpeaking } = useTextToSpeechVideo();
  const { mutate: generateProfile, isPending: isProfiling } = useGenerateProfile();

  // Attach video stream to video element when available
  useEffect(() => {
    if (videoPreviewRef.current && recorderState.videoStream) {
      videoPreviewRef.current.srcObject = recorderState.videoStream;
    }
  }, [recorderState.videoStream]);

  // Current question info
  const currentQuestion = useMemo(() => {
    if (!videoSession || currentQuestionIndex >= videoSession.questions.length) {
      return null;
    }
    return videoSession.questions[currentQuestionIndex];
  }, [videoSession, currentQuestionIndex]);

  const isLastQuestion = useMemo(() => {
    return videoSession ? currentQuestionIndex >= videoSession.questions.length - 1 : false;
  }, [videoSession, currentQuestionIndex]);

  // Start video interview session
  const onStartInterview = () => {
    if (!jobDescription.trim()) {
      toast({ title: 'Add a job description', description: 'Describe the role to tailor questions.', variant: 'destructive' });
      return;
    }

    if (!recorderState.isSupported) {
      toast({ title: 'Video not supported', description: 'Your browser does not support video recording.', variant: 'destructive' });
      return;
    }

    startVideoSession(
      { job_description: jobDescription, interview_type: interviewType, num_questions: numQuestions },
      {
        onSuccess: async (res: any) => {
          setVideoSession({
            session_id: res.session_id,
            questions: res.questions || [],
            current_question_index: 0,
            total_questions: res.total_questions,
            responses: []
          });
          setCurrentQuestionIndex(0);
          setProfileSummary(null);
          
          // Start camera preview immediately for real-time feel
          await recorderControls.startPreview();
          
          toast({ title: 'Interview started', description: `${res.total_questions} questions ready. Click the play button to hear the first question.` });
        },
        onError: () => toast({ title: 'Failed to start', description: 'Try again in a moment.', variant: 'destructive' }),
      }
    );
  };

  // Play current question using TTS
  const playQuestion = () => {
    if (!currentQuestion) return;

    setIsQuestionPlaying(true);
    textToSpeech(
      { text: currentQuestion.question },
      {
        onSuccess: (res: any) => {
          if (res.success && res.audio_data) {
            // Create audio from base64 and play
            const audio = new Audio(`data:audio/mp3;base64,${res.audio_data}`);
            audio.onended = () => setIsQuestionPlaying(false);
            audio.onerror = () => {
              setIsQuestionPlaying(false);
              toast({ title: 'Playback failed', description: 'Could not play question audio.', variant: 'destructive' });
            };
            audio.play();
          } else {
            setIsQuestionPlaying(false);
          }
        },
        onError: () => {
          setIsQuestionPlaying(false);
          toast({ title: 'TTS failed', description: 'Could not convert text to speech.', variant: 'destructive' });
        }
      }
    );
  };

  // Submit video response
  const onSubmitVideoResponse = async () => {
    if (!videoSession || !currentQuestion || !recorderState.audioBlob) {
      toast({ title: 'No recording', description: 'Please record your answer first.', variant: 'destructive' });
      return;
    }

    try {
      // Convert audio blob to base64
      const audioBase64 = await blobToBase64(recorderState.audioBlob);

      // Process video response (speech to text from audio track)
      processVideoResponse(
        {
          session_id: videoSession.session_id,
          audio_data: audioBase64,
          question_index: currentQuestionIndex
        },
        {
          onSuccess: (res: any) => {
            if (res.success && res.transcribed_text) {
              // Analyze the transcribed response
              analyzeVideoAndNext(
                {
                  session_id: videoSession.session_id,
                  question_index: currentQuestionIndex,
                  transcription: res.transcribed_text
                },
                {
                  onSuccess: (analysisRes: any) => {
                    // Update session with response and analysis
                    const updatedSession = { ...videoSession };
                    updatedSession.responses.push({
                      question: currentQuestion.question,
                      response_text: res.transcribed_text,
                      analysis: analysisRes.analysis
                    });
                    setVideoSession(updatedSession);

                    // Clear recording
                    recorderControls.clearRecording();

                    if (currentQuestionIndex >= videoSession.total_questions - 1) {
                      // Interview complete - generate profile
                      generateProfile(
                        { responses: updatedSession.responses },
                        {
                          onSuccess: (profileRes: any) => {
                            const p = profileRes?.profile || profileRes || {};
                            setProfileSummary(p);
                            // Stash insight for dashboard
                            const profileScore = p.overall_performance || p.overall_score || p.score || 80;
                            const strengths = p.strengths || p.highlights || ['Communication', 'Problem Solving'];
                            const improvementAreas = p.improvement_areas || p.suggestions || ['System Design'];
                            const readinessLevel = p.interview_readiness || p.readiness || 'Good';
                            stashInterviewInsight({ profileScore, strengths, improvementAreas, readinessLevel, timestamp: Date.now() });
                            toast({ title: 'Interview Complete!', description: 'Your profile has been generated.' });
                            // Stop video preview
                            recorderControls.stopPreview();
                          },
                          onError: () => toast({ title: 'Profile failed', description: 'Could not generate profile.', variant: 'destructive' }),
                        }
                      );
                    } else {
                      // Move to next question
                      setCurrentQuestionIndex(currentQuestionIndex + 1);
                      toast({ 
                        title: 'Response analyzed', 
                        description: `Score: ${analysisRes.analysis?.overall_score || 'N/A'}/10. Moving to next question.` 
                      });
                    }
                  },
                  onError: () => toast({ title: 'Analysis failed', description: 'Could not analyze your response.', variant: 'destructive' }),
                }
              );
            } else {
              toast({ title: 'Transcription failed', description: 'Could not convert speech to text.', variant: 'destructive' });
            }
          },
          onError: () => toast({ title: 'Processing failed', description: 'Could not process video response.', variant: 'destructive' }),
        }
      );
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to process audio.', variant: 'destructive' });
    }
  };  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl">
      {/* Header */}
      <div className="text-center mb-8">
        <div className="flex justify-center mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-light text-accent ring-1 ring-border">
            <Video className="h-7 w-7" />
          </div>
        </div>
        <h1 className="text-3xl font-bold mb-2">Video Interview Coach</h1>
        <p className="text-xl text-muted-foreground">Practice with AI video interviews - answer on camera and get instant feedback</p>
        
        {/* Real-time Interview Banner */}
        <div className="mt-6 max-w-2xl mx-auto">
          <Card className="border-2 border-primary/20 bg-gradient-to-r from-primary/5 to-accent/5">
            <CardContent className="p-6">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Zap className="h-5 w-5" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-semibold text-lg">Try Real-Time Interview</h3>
                    <p className="text-sm text-muted-foreground">Live interactive experience with instant AI feedback</p>
                  </div>
                </div>
                <Button 
                  onClick={() => navigate('/interview/realtime')}
                  variant="hero"
                  size="lg"
                  className="whitespace-nowrap"
                >
                  <Zap className="h-4 w-4 mr-2" />
                  Go Live
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Step 1: Configure & Start Session */}
      <Card className="mb-8">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" /> Configure Video Interview</CardTitle>
          <CardDescription>Describe the role and start your video interview session</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-2">
              <Label htmlFor="jd">Target Role Description</Label>
              <Textarea 
                id="jd" 
                value={jobDescription} 
                onChange={(e) => setJobDescription(e.target.value)} 
                className="min-h-[110px]" 
                placeholder="Paste or describe the job description..."
                disabled={!!videoSession}
              />
            </div>
            <div className="space-y-3">
              <div className="space-y-2">
                <Label>Interview Type</Label>
                <Select value={interviewType} onValueChange={setInterviewType} disabled={!!videoSession}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Types</SelectLabel>
                      {INTERVIEW_TYPES.map(t => (<SelectItem key={t} value={t}>{t}</SelectItem>))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="num">Number of Questions</Label>
                <Input 
                  id="num" 
                  type="number" 
                  min={3} 
                  max={12} 
                  value={numQuestions} 
                  onChange={(e) => setNumQuestions(Number(e.target.value))}
                  disabled={!!videoSession}
                />
              </div>
                            {!videoSession ? (
                <Button onClick={onStartInterview} disabled={isStarting} size="lg" className="w-full bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700">
                  {isStarting ? 'Generating Interview...' : 'Start Video Interview'}
                </Button>
              ) : (
                <Button variant="outline" onClick={() => {
                    setVideoSession(null);
                    setCurrentQuestionIndex(0);
                    setProfileSummary(null);
                    recorderControls.stopPreview();
                  }}
                  className="w-full"
                >
                  End Interview
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Step 2: Video Interview Session */}
      {videoSession && (
        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Video Interview Session</CardTitle>
            <CardDescription>Your camera is active throughout the interview. Answer questions on camera and record your video responses.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-6">
              {/* Progress */}
              <div className="flex items-center justify-between">
                <div className="text-sm text-muted-foreground">
                  Question {currentQuestionIndex + 1} of {videoSession.total_questions}
                </div>
                <div className="w-40">
                  <Progress value={((currentQuestionIndex + 1) / videoSession.total_questions) * 100} className="h-2" />
                </div>
              </div>

              {currentQuestion && (
                <div className="p-6 border rounded-lg bg-card-hover space-y-4">
                  {/* Question Display */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-lg">Q{currentQuestionIndex + 1}. {currentQuestion.question}</h3>
                      {currentQuestion.type && <Badge variant="secondary">{currentQuestion.type}</Badge>}
                      {currentQuestion.difficulty && (
                        <Badge variant={currentQuestion.difficulty > 3 ? "destructive" : "default"}>
                          Difficulty: {currentQuestion.difficulty}/5
                        </Badge>
                      )}
                    </div>
                    
                    {currentQuestion.suggested_time && (
                      <div className="text-sm text-muted-foreground">
                        Suggested time: {currentQuestion.suggested_time} minutes
                      </div>
                    )}
                  </div>

                  {/* Audio Controls */}
                  <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-lg">
                    <Button
                      onClick={playQuestion}
                      disabled={isQuestionPlaying || isSpeaking}
                      variant="outline"
                      size="sm"
                    >
                      {isQuestionPlaying ? (
                        <>
                          <VolumeX className="h-4 w-4 mr-2" />
                          Playing...
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-4 w-4 mr-2" />
                          Play Question
                        </>
                      )}
                    </Button>
                    
                    <div className="text-sm text-muted-foreground">
                      Click to hear the question read aloud
                    </div>
                  </div>

                  {/* Video Preview */}
                  {recorderState.videoStream && (
                    <div className="relative rounded-lg overflow-hidden bg-black shadow-lg">
                      <video
                        ref={videoPreviewRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-80 object-cover"
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        <div className="bg-red-500/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-sm">
                          <Camera className="h-3.5 w-3.5" />
                          {recorderState.isRecording ? (
                            <>
                              <span className="animate-pulse">● REC</span>
                              <span>{formatDuration(recorderState.duration)}</span>
                            </>
                          ) : (
                            'Camera Ready'
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Voice Recording */}
                  <div className="space-y-4 p-4 bg-muted/30 rounded-lg">
                    <div className="flex items-center gap-4">
                      {!recorderState.isRecording ? (
                        <Button
                          onClick={recorderControls.startRecording}
                          disabled={!recorderState.isSupported || isProcessing}
                          variant="destructive"
                          size="lg"
                        >
                          <Video className="h-5 w-5 mr-2" />
                          Start Recording
                        </Button>
                      ) : (
                        <Button
                          onClick={recorderControls.stopRecording}
                          variant="outline"
                          size="lg"
                        >
                          <VideoOff className="h-5 w-5 mr-2" />
                          Stop Recording ({formatDuration(recorderState.duration)})
                        </Button>
                      )}

                      {recorderState.audioBlob && !recorderState.isRecording && (
                        <>
                          <Button
                            onClick={recorderControls.playRecording}
                            variant="outline"
                            size="sm"
                          >
                            <Play className="h-4 w-4 mr-2" />
                            Play
                          </Button>
                          <Button
                            onClick={recorderControls.clearRecording}
                            variant="ghost"
                            size="sm"
                          >
                            <RotateCcw className="h-4 w-4 mr-2" />
                            Clear
                          </Button>
                        </>
                      )}
                    </div>

                    {recorderState.audioBlob && (
                      <div className="text-sm text-success">
                        ✅ Recording ready ({formatDuration(recorderState.duration)})
                      </div>
                    )}

                    {!recorderState.isSupported && (
                      <div className="text-sm text-destructive">
                        ⚠️ Voice recording not supported in your browser
                      </div>
                    )}
                  </div>

                  {/* Submit Response */}
                  <div className="flex items-center justify-between">
                    <div className="text-sm text-muted-foreground">
                      Record your answer and submit to continue
                    </div>
                    <Button
                      onClick={onSubmitVideoResponse}
                      disabled={!recorderState.audioBlob || isProcessing || isAnalyzing}
                      variant="hero"
                    >
                      {isProcessing || isAnalyzing ? 'Processing...' : 
                       isLastQuestion ? 'Submit & Finish' : 'Submit & Next'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Profile Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Target className="h-5 w-5" /> Interview Profile</CardTitle>
          <CardDescription>Your voice interview results and feedback</CardDescription>
        </CardHeader>
        <CardContent>
          {isProfiling ? (
            <LoadingCard message="Analyzing your voice interview performance..." />
          ) : profileSummary ? (
            <div className="grid md:grid-cols-3 gap-6">
              <div className="space-y-3">
                <div className="text-xs text-muted-foreground">Overall Performance</div>
                <div className="flex items-center gap-2">
                  <Progress value={((profileSummary.overall_performance || profileSummary.overall_score || 0) * 10)} className="h-2" />
                  <span className="text-sm font-medium">{profileSummary.overall_performance || profileSummary.overall_score || 0}/10</span>
                </div>
                <Separator />
                <div className="text-xs text-muted-foreground">Interview Readiness</div>
                <div className="inline-flex items-center gap-2 p-2 rounded-md bg-success-light text-success text-sm">
                  <Lightbulb className="h-4 w-4" /> {profileSummary.interview_readiness || 'Good'}
                </div>
              </div>
              <div>
                <div className="text-sm font-semibold mb-2">Top Strengths</div>
                <ul className="text-sm list-disc list-inside text-muted-foreground space-y-1">
                  {(profileSummary.strengths || []).map((s: string, i: number) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              <div>
                <div className="text-sm font-semibold mb-2">Improvement Areas</div>
                <ul className="text-sm list-disc list-inside text-muted-foreground space-y-1">
                  {(profileSummary.improvement_areas || []).map((s: string, i: number) => <li key={i}>{s}</li>)}
                </ul>
              </div>
            </div>
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              {videoSession ? 
                'Complete your video interview to see your profile and feedback.' : 
                'Start a video interview to practice and get personalized feedback.'
              }
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default Interview;
import { useMutation } from '@tanstack/react-query';
import { api, aiApi } from '@/lib/api';

// Resume Writer - Direct to Python backend, no storage
export const useResumeWriter = () => {
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      
      // Direct call to Python AI backend, no database storage
      const response = await aiApi.post('/resume_writer', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    },
  });
};

// Download rewritten resume as text file
export const useDownloadResumeText = () => {
  return useMutation({
    mutationFn: async (rewritten_resume: string) => {
      const response = await api.post('/resume_writer/text-download', 
        { rewritten_resume },
        { responseType: 'blob' }
      );
      return response.data as Blob;
    },
  });
};

// Download rewritten resume as PDF file
export const useDownloadResumePdf = () => {
  return useMutation({
    mutationFn: async ({ rewritten_resume, templateId = 'ats' }: { rewritten_resume: string; templateId?: string }) => {
      const response = await api.post('/resume_writer/pdf-download', 
        { rewritten_resume, templateId },
        { responseType: 'blob' }
      );
      return response.data as Blob;
    },
  });
};

// Create Report
export const useCreateReport = () => {
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      const base = aiApi.defaults.baseURL || 'http://127.0.0.1:8000';
      const url = `${base}/create_report`;
      const resp = await fetch(url, { method: 'POST', body: formData });
      const text = await resp.text();
      let data: any = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
      if (!resp.ok) {
        const err: any = new Error('Create report failed');
        err.response = { status: resp.status, data };
        throw err;
      }
      return data;
    },
  });
};

// Aggregate Report
export const useAggregateReport = () => {
  return useMutation({
    mutationFn: async (payload: any) => {
      const response = await api.post('/create_report/aggregate', payload);
      return response.data;
    },
  });
};

// AI Interviewer - Generate Questions
export const useGenerateQuestions = () => {
  return useMutation({
    mutationFn: async (data: {
      job_description: string;
      interview_type: string;
      num_questions: number;
    }) => {
      const response = await aiApi.post('/ai_interviewer/generate_questions', data);
      return response.data;
    },
  });
};

// AI Interviewer - Analyze Response
export const useAnalyzeResponse = () => {
  return useMutation({
    mutationFn: async (data: {
      question: string;
      response: string;
      question_type: string;
    }) => {
      const response = await aiApi.post('/ai_interviewer/analyze_response', data);
      return response.data;
    },
  });
};

// AI Interviewer - Generate Profile
export const useGenerateProfile = () => {
  return useMutation({
    mutationFn: async (data: { responses: Array<any> }) => {
      const response = await aiApi.post('/ai_interviewer/generate_profile', data);
      return response.data;
    },
  });
};

// Video Interview - Start Session
export const useStartVideoSession = () => {
  return useMutation({
    mutationFn: async (data: {
      job_description: string;
      interview_type?: string;
      num_questions?: number;
    }) => {
      // Use NestJS backend (with JWT auth) which proxies to Python backend and saves to DB
      const response = await api.post('/ai_interviewer/voice/start_session', data);
      return response.data;
    },
  });
};

// Video Interview - Process Video Response (audio from video)
export const useProcessVideoResponse = () => {
  return useMutation({
    mutationFn: async (data: {
      session_id: string;
      audio_data: string;
      question_index: number;
    }) => {
      const response = await aiApi.post('/ai_interviewer/video/process_response', data);
      return response.data;
    },
  });
};

// Video Interview - Analyze and Get Next
export const useAnalyzeVideoAndNext = () => {
  return useMutation({
    mutationFn: async (data: {
      session_id: string;
      question_index: number;
      transcription: string;
    }) => {
      const response = await aiApi.post('/ai_interviewer/video/analyze_and_next', data);
      return response.data;
    },
  });
};

// Video Interview - Text to Speech
export const useTextToSpeechVideo = () => {
  return useMutation({
    mutationFn: async (data: {
      text: string;
      voice?: string;
    }) => {
      const response = await aiApi.post('/ai_interviewer/video/text_to_speech', data);
      return response.data;
    },
  });
};

// Job Matcher - Analyze CV
export const useAnalyzeCv = () => {
  return useMutation({
    mutationFn: async (data: { resume_text: string }) => {
      // Use NestJS backend (with JWT auth) which proxies to Python backend
      const response = await api.post('/job_matcher/analyze_cv', data);
      return response.data;
    },
  });
};

// Job Matcher - Search Jobs
export const useSearchJobs = () => {
  return useMutation({
    mutationFn: async (params: {
      keywords: string;
      location?: string;
      max_jobs: string | number;
      region?: string;
      remote_ok?: string | boolean;
      currency?: string;
    }) => {
      // Use NestJS backend (with JWT auth) which proxies to Python backend
      // Build query string manually to ensure it works with POST
      const queryParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          queryParams.append(key, String(value));
        }
      });
      const response = await api.post(`/job_matcher/search_jobs?${queryParams.toString()}`, {});
      return response.data;
    },
  });
};

// Auth - Register
export const useRegister = () => {
  return useMutation({
    mutationFn: async (data: { email: string; name: string; password: string }) => {
      const res = await api.post('/auth/register', data);
      const out = res.data;
      if (out?.access_token) {
        localStorage.setItem('auth_token', out.access_token);
        localStorage.setItem('auth_user', JSON.stringify(out.user));
      }
      return out;
    },
  });
};

// Auth - Login
export const useLogin = () => {
  return useMutation({
    mutationFn: async (data: { email: string; password: string }) => {
      const res = await api.post('/auth/login', data);
      const out = res.data;
      if (out?.access_token) {
        localStorage.setItem('auth_token', out.access_token);
        localStorage.setItem('auth_user', JSON.stringify(out.user));
      }
      return out;
    },
  });
};

// Auth - Me
export const useMe = () => {
  return useMutation({
    mutationFn: async () => {
      const res = await api.get('/auth/me');
      const user = res.data;
      if (user) localStorage.setItem('auth_user', JSON.stringify(user));
      return user;
    },
  });
};

// Profile - Update
export const useUpdateProfile = () => {
  return useMutation({
    mutationFn: async (data: { name?: string; avatarUrl?: string }) => {
      const res = await api.patch('/profile', data);
      const user = res.data;
      if (user) localStorage.setItem('auth_user', JSON.stringify(user));
      return user;
    },
  });
};

// Auth - Logout (client only)
export const useLogout = () => {
  return useMutation({
    mutationFn: async () => {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_user');
      return true;
    },
  });
};

// Footprint Scanner - GitHub
export const useAnalyzeGithub = () => {
  return useMutation({
    mutationFn: async (params: {
      username: string;
      target_role?: string;
      region?: string;
    }) => {
      // Use NestJS backend (with JWT auth) which proxies to Python backend
      // Build query string manually to ensure it works with POST
      const queryParams = new URLSearchParams();
      queryParams.append('username', params.username);
      if (params.target_role) {
        queryParams.append('target_role', params.target_role);
      }
      if (params.region) {
        queryParams.append('region', params.region);
      }
      const response = await api.post(`/footprint_scanner/analyze_github?${queryParams.toString()}`, {});
      return response.data;
    },
  });
};

// Footprint Scanner - StackOverflow
export const useAnalyzeStackOverflow = () => {
  return useMutation({
    mutationFn: async (params: { user_id: string }) => {
      // Use NestJS backend (with JWT auth) which proxies to Python backend
      // Build query string manually to ensure it works with POST
      const queryParams = new URLSearchParams();
      queryParams.append('user_id', params.user_id);
      const response = await api.post(`/footprint_scanner/analyze_stackoverflow?${queryParams.toString()}`, {});
      return response.data;
    },
  });
};

// Resume - Get History
export const useResumeHistory = () => {
  return useMutation({
    mutationFn: async () => {
      const response = await api.get('/resume/history');
      return response.data;
    },
  });
};

// Interview - Get History
export const useInterviewHistory = () => {
  return useMutation({
    mutationFn: async () => {
      const response = await api.get('/ai_interviewer/history');
      return response.data;
    },
  });
};

// Job Search - Get History
export const useJobSearchHistory = () => {
  return useMutation({
    mutationFn: async () => {
      const response = await api.get('/job_matcher/history');
      return response.data;
    },
  });
};

// Footprint - Get History
export const useFootprintHistory = () => {
  return useMutation({
    mutationFn: async () => {
      const response = await api.get('/footprint_scanner/history');
      return response.data;
    },
  });
};
from dataclasses import dataclass
from typing import List, Optional, Dict, Any
import requests
import os
import json
import re
from urllib.parse import quote
from requests.adapters import HTTPAdapter
from urllib3.util import Retry
from datetime import datetime
from dotenv import load_dotenv

# Load environment variables
load_dotenv()


@dataclass
class JobData:
    title: str
    company: str
    location: str
    job_link: str
    posted_date: str
    salary_min: Optional[int] = None
    salary_max: Optional[int] = None
    description: Optional[str] = None

@dataclass
class CandidateProfile:
    name: str
    email: str
    location: str
    skills: List[str]
    experience_years: int
    education: List[str]
    certifications: List[str]
    preferred_locations: List[str]
    salary_expectation: Optional[int]
    job_type_preference: str
    resume_text: str

@dataclass
class JobOpportunity:
    title: str
    company: str
    location: str
    description: str
    required_skills: List[str]
    preferred_skills: List[str]
    experience_level: str
    salary_range: Optional[tuple]
    job_type: str
    posted_date: datetime
    application_url: str
    match_score: float = 0.0


class JobAPIConfig:
    """Configuration for JSearch API"""
    
    # API Key from environment variable
    RAPIDAPI_KEY = os.getenv("RAPIDAPI_KEY", "")
    
    # JSearch API (RapidAPI)
    JSEARCH_URL = "https://jsearch.p.rapidapi.com/search"
    JSEARCH_HEADERS = {
        "x-rapidapi-key": RAPIDAPI_KEY,
        "x-rapidapi-host": "jsearch.p.rapidapi.com"
    }


class JobAPIClient:
    """Client for fetching jobs from JSearch API"""
    
    def __init__(self):
        """Initialize the JSearch API client"""
        self.session = self._setup_session()
    
    def _setup_session(self) -> requests.Session:
        """Setup requests session with retry logic"""
        session = requests.Session()
        retries = Retry(
            total=3,
            backoff_factor=0.5,
            status_forcelist=[429, 500, 502, 503, 504]
        )
        session.mount("https://", HTTPAdapter(max_retries=retries))
        return session
    
    def search_jobs(
        self,
        keywords: str,
        location: str,
        max_jobs: int = 10,
        country: str = "us",
        date_posted: str = "all"
    ) -> List[JobData]:
        """
        Search for jobs using JSearch API
        
        Args:
            keywords: Job title or keywords (e.g., "developer jobs")
            location: Location (e.g., "chicago", "tunis")
            max_jobs: Maximum number of jobs to return (default: 50)
            country: Country code (e.g., "us", "tn", "fr") (default: "us")
            date_posted: Date filter - "all", "today", "3days", "week", "month" (default: "all")
        
        Returns:
            List of JobData objects
        """
        try:
            # Build query string
            query = f"{keywords} in {location}"
            
            params = {
                "query": query,
                "page": "1",
                "num_pages": "1",
                "country": country,
                "date_posted": date_posted
            }
            
            response = self.session.get(
                JobAPIConfig.JSEARCH_URL,
                params=params,
                headers=JobAPIConfig.JSEARCH_HEADERS,
                timeout=10
            )
            
            if response.status_code != 200:
                return []
            
            data = response.json()
            jobs = []
            
            for item in data.get("data", [])[:max_jobs]:
                job = JobData(
                    title=item.get("job_title", "N/A"),
                    company=item.get("employer_name", "N/A"),
                    location=item.get("job_city", location) or location,
                    job_link=item.get("job_apply_link", item.get("job_google_link", "#")),
                    posted_date=item.get("job_posted_at_datetime_utc", "N/A"),
                    salary_min=item.get("job_min_salary"),
                    salary_max=item.get("job_max_salary"),
                    description=item.get("job_description", "")[:500]  # Limit description
                )
                jobs.append(job)
            
            return jobs
            
        except Exception as e:
            return []
    
    def save_results(self, jobs: List[JobData], filename: str = "jsearch_jobs.json") -> None:
        """Save job results to JSON file"""
        if not jobs:
            return
        
        with open(filename, "w", encoding="utf-8") as f:
            json.dump([vars(job) for job in jobs], f, indent=2, ensure_ascii=False)


class JobMatcher:
    def __init__(self):
        """Initialize JobMatcher with JSearch API client"""
        self.api_client = JobAPIClient()
    
    def extract_skills_from_text(self, text: str) -> List[str]:
        """Extract skills from resume text"""
        # Common technical skills
        skill_keywords = [
            'python', 'javascript', 'java', 'c++', 'c#', 'php', 'ruby', 'go', 'rust', 'swift', 'kotlin',
            'react', 'angular', 'vue', 'node.js', 'django', 'flask', 'spring', 'express', 'laravel',
            'sql', 'mysql', 'postgresql', 'mongodb', 'redis', 'elasticsearch',
            'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'jenkins', 'git', 'github', 'gitlab',
            'machine learning', 'ai', 'data science', 'pandas', 'numpy', 'tensorflow', 'pytorch',
            'html', 'css', 'bootstrap', 'sass', 'webpack', 'gulp',
            'agile', 'scrum', 'kanban', 'devops', 'ci/cd', 'microservices',
            'excel', 'power bi', 'tableau', 'salesforce', 'marketing', 'finance', 'accounting',
            'project management', 'leadership', 'communication', 'analytics', 'strategy'
        ]
        
        text_lower = text.lower()
        found_skills = []
        for skill in skill_keywords:
            if skill in text_lower:
                found_skills.append(skill)
        
        return list(set(found_skills))
    
    def determine_job_categories(self, skills: List[str], experience_years: int, education: List[str]) -> List[str]:
        """Determine job categories based on skills and experience"""
        categories = []
        
        # Technical roles
        if any(skill in skills for skill in ['python', 'javascript', 'java', 'c++', 'c#', 'php', 'ruby', 'go']):
            if any(skill in skills for skill in ['machine learning', 'ai', 'data science', 'pandas', 'numpy']):
                categories.append("Data Science & AI")
            elif any(skill in skills for skill in ['react', 'angular', 'vue', 'html', 'css']):
                categories.append("Frontend Development")
            elif any(skill in skills for skill in ['node.js', 'django', 'flask', 'spring', 'express']):
                categories.append("Backend Development")
            elif any(skill in skills for skill in ['aws', 'azure', 'gcp', 'docker', 'kubernetes']):
                categories.append("DevOps & Cloud")
            else:
                categories.append("Software Development")
        
        # Business roles
        if any(skill in skills for skill in ['excel', 'power bi', 'tableau', 'analytics', 'finance', 'accounting']):
            categories.append("Business Analytics & Finance")
        
        if any(skill in skills for skill in ['marketing', 'sales', 'strategy', 'communication']):
            categories.append("Marketing & Sales")
        
        if any(skill in skills for skill in ['project management', 'leadership', 'agile', 'scrum']):
            categories.append("Project Management & Leadership")
        
        # If no specific categories found, determine based on experience
        if not categories:
            if experience_years >= 5:
                categories.append("Senior Professional")
            elif experience_years >= 2:
                categories.append("Mid-Level Professional")
            else:
                categories.append("Entry-Level Professional")
        
        return categories
    
    def generate_job_keywords(self, categories: List[str], skills: List[str]) -> str:
        """Generate job search keywords based on categories and skills"""
        keyword_mapping = {
            "Data Science & AI": ["Data Scientist", "Machine Learning Engineer", "AI Engineer", "Data Analyst"],
            "Frontend Development": ["Frontend Developer", "React Developer", "UI/UX Developer", "Web Developer"],
            "Backend Development": ["Backend Developer", "Python Developer", "Java Developer", "API Developer"],
            "DevOps & Cloud": ["DevOps Engineer", "Cloud Engineer", "AWS Engineer", "Infrastructure Engineer"],
            "Software Development": ["Software Engineer", "Software Developer", "Full Stack Developer"],
            "Business Analytics & Finance": ["Business Analyst", "Financial Analyst", "Data Analyst", "Business Intelligence"],
            "Marketing & Sales": ["Marketing Manager", "Sales Manager", "Digital Marketing", "Business Development"],
            "Project Management & Leadership": ["Project Manager", "Team Lead", "Product Manager", "Scrum Master"]
        }
        
        keywords = []
        for category in categories:
            if category in keyword_mapping:
                keywords.extend(keyword_mapping[category])
        
        # Add specific skills as keywords
        tech_skills = [skill for skill in skills if skill in ['python', 'javascript', 'java', 'react', 'angular', 'vue', 'django', 'flask']]
        if tech_skills:
            keywords.extend([f"{skill.title()} Developer" for skill in tech_skills[:3]])  # Limit to top 3
        
        return " OR ".join(keywords[:10])  # Limit to 10 keywords
    
    def analyze_cv(self, resume_text: str) -> Dict[str, Any]:
        """Analyze CV and extract all relevant information"""
        # Extract skills
        skills = self.extract_skills_from_text(resume_text)
        
        # Extract experience years
        experience_years = self._extract_experience_years(resume_text)
        
        # Extract education
        education = self._extract_education(resume_text)
        
        # Extract certifications
        certifications = self._extract_certifications(resume_text)
        
        # Determine job categories
        categories = self.determine_job_categories(skills, experience_years, education)
        
        # Generate job keywords
        job_keywords = self.generate_job_keywords(categories, skills)
        
        return {
            "skills": skills,
            "experience_years": experience_years,
            "education": education,
            "certifications": certifications,
            "job_categories": categories,
            "job_keywords": job_keywords,
            "suggested_roles": self._get_suggested_roles(categories, experience_years)
        }
    
    def _extract_experience_years(self, text: str) -> int:
        """Extract years of experience from resume text"""
        patterns = [
            r'(\d+)\+?\s*years?\s*(?:of\s*)?experience',
            r'(\d+)\+?\s*years?\s*(?:in\s*)?(?:the\s*)?field',
            r'(\d+)\s*to\s*(\d+)\s*years?\s*experience'
        ]
        
        for pattern in patterns:
            matches = re.findall(pattern, text, re.IGNORECASE)
            if matches:
                if isinstance(matches[0], tuple):
                    return int(matches[0][0])
                else:
                    return int(matches[0])
        
        return 2  # Default to 2 years if not found
    
    def _extract_education(self, text: str) -> List[str]:
        """Extract education information from resume text"""
        education = []
        
        degree_patterns = [
            r'(Bachelor|Master|PhD|B\.S\.|M\.S\.|Ph\.D\.|B\.A\.|M\.A\.)\s*(?:in\s*)?([A-Za-z\s]+)',
            r'(Computer Science|Engineering|Mathematics|Physics|Business|Economics)',
        ]
        
        for pattern in degree_patterns:
            matches = re.findall(pattern, text, re.IGNORECASE)
            for match in matches:
                if isinstance(match, tuple):
                    education.append(f"{match[0]} {match[1]}")
                else:
                    education.append(match)
        
        return list(set(education)) if education else ["Bachelor's Degree"]
    
    def _extract_certifications(self, text: str) -> List[str]:
        """Extract certifications from resume text"""
        certifications = []
        
        cert_patterns = [
            r'(AWS|Azure|GCP|Google Cloud|Amazon Web Services)\s*[Cc]ertified',
            r'(PMP|CISSP|CISA|CISM|ITIL|Agile|Scrum)\s*[Cc]ertified?',
            r'(Microsoft|Oracle|Cisco|CompTIA)\s*[Cc]ertified?',
        ]
        
        for pattern in cert_patterns:
            matches = re.findall(pattern, text, re.IGNORECASE)
            certifications.extend(matches)
        
        return list(set(certifications))
    
    def _get_suggested_roles(self, categories: List[str], experience_years: int) -> List[str]:
        """Get suggested job roles based on categories and experience"""
        role_mapping = {
            "Data Science & AI": ["Data Scientist", "Machine Learning Engineer", "AI Engineer", "Data Analyst"],
            "Frontend Development": ["Frontend Developer", "React Developer", "UI Developer", "Web Developer"],
            "Backend Development": ["Backend Developer", "Python Developer", "Java Developer", "API Developer"],
            "DevOps & Cloud": ["DevOps Engineer", "Cloud Engineer", "AWS Engineer", "Infrastructure Engineer"],
            "Software Development": ["Software Engineer", "Software Developer", "Full Stack Developer"],
            "Business Analytics & Finance": ["Business Analyst", "Financial Analyst", "Data Analyst"],
            "Marketing & Sales": ["Marketing Manager", "Sales Manager", "Digital Marketing Specialist"],
            "Project Management & Leadership": ["Project Manager", "Team Lead", "Product Manager"]
        }
        
        suggested_roles = []
        for category in categories:
            if category in role_mapping:
                # Adjust roles based on experience level
                if experience_years >= 5:
                    suggested_roles.extend([f"Senior {role}" for role in role_mapping[category][:2]])
                elif experience_years >= 2:
                    suggested_roles.extend(role_mapping[category][:2])
                else:
                    suggested_roles.extend([f"Junior {role}" for role in role_mapping[category][:2]])
        
        return suggested_roles[:5]  # Return top 5 roles
    
    def search_jobs_for_candidate(
        self,
        resume_text: str,
        location: str = "Tunisia",
        max_jobs: int = 50
    ) -> Dict[str, Any]:
        """
        Analyze candidate's resume and search for matching jobs
        
        Args:
            resume_text: The candidate's resume text
            location: Job location to search
            max_jobs: Maximum number of jobs to return
        
        Returns:
            Dictionary containing CV analysis and matching jobs
        """
        # Analyze CV
        cv_analysis = self.analyze_cv(resume_text)
        
        # Search for jobs using the job keywords
        jobs = self.api_client.search_jobs(
            keywords=cv_analysis["job_keywords"],
            location=location,
            max_jobs=max_jobs
        )
        
        return {
            "cv_analysis": cv_analysis,
            "jobs": [vars(job) for job in jobs],
            "total_jobs_found": len(jobs)
        }

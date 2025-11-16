from dataclasses import dataclass
from typing import Dict, List, Optional, Any
import os
import requests
from datetime import datetime, timezone
from dotenv import load_dotenv

load_dotenv()


@dataclass
class GitHubProfile:
    username: str
    name: Optional[str]
    avatar_url: Optional[str]
    bio: Optional[str]
    company: Optional[str]
    location: Optional[str]
    blog: Optional[str]
    public_repos: int
    followers: int
    following: int
    total_stars: int
    total_forks: int
    languages: Dict[str, int]
    recent_activity: List[Dict[str, Any]]
    orgs: List[Dict[str, Any]]
    top_repos: List[Dict[str, Any]]


@dataclass
class StackOverflowProfile:
    user_id: str
    display_name: Optional[str]
    reputation: int
    badge_counts: Dict[str, int]
    profile_image: Optional[str]
    location: Optional[str]
    website_url: Optional[str]
    about_me: Optional[str]
    view_count: Optional[int]
    creation_date: Optional[str]
    last_access_date: Optional[str]
    answers: int
    questions: int
    accepted_answer_rate: Optional[float]
    top_tags: List[Dict[str, Any]]
    top_question_tags: List[Dict[str, Any]]
    recent_questions: List[Dict[str, Any]]
    recent_answers: List[Dict[str, Any]]


class FootprintScanner:
    def __init__(self) -> None:
        self.github_token = os.getenv("GITHUB_TOKEN")
        self.stackexchange_key = os.getenv("STACKEXCHANGE_KEY")

    def analyze_github_profile(
        self, 
        username: str, 
        target_role: str = "Software Developer", 
        region: str = "Global"
    ) -> GitHubProfile:
        """Analyze GitHub profile using official GitHub REST API"""
        if not username or not username.strip():
            raise ValueError("GitHub username is required")

        headers = {
            "Accept": "application/vnd.github.v3+json",
            "Authorization": f"token {self.github_token}",
            "User-Agent": "UtopiaHire-Platform/1.0",
        }
        
        if self.github_token:
            headers["Authorization"] = f"Bearer {self.github_token}"

        try:
            user = self._github_request(f"https://api.github.com/users/{username}", headers)
            repos = self._github_request(
                f"https://api.github.com/users/{username}/repos",
                headers,
                params={"per_page": 100, "sort": "updated", "direction": "desc"}
            )
            events = self._github_request(
                f"https://api.github.com/users/{username}/events/public",
                headers,
                params={"per_page": 20}
            )
            orgs = self._github_request(f"https://api.github.com/users/{username}/orgs", headers)

        except ValueError as e:
            if "not found" in str(e).lower():
                raise ValueError(f"GitHub user '{username}' not found")
            raise

        total_stars = 0
        total_forks = 0
        languages: Dict[str, int] = {}

        for i, repo in enumerate(repos[:30]):
            total_stars += int(repo.get("stargazers_count", 0) or 0)
            total_forks += int(repo.get("forks_count", 0) or 0)

            try:
                langs = self._github_request(
                    f"https://api.github.com/repos/{username}/{repo.get('name')}/languages",
                    headers
                )
                for lang, bytes_count in langs.items():
                    languages[lang] = languages.get(lang, 0) + int(bytes_count or 0)
            except Exception:
                pass

        recent_activity = [
            {
                "type": ev.get("type"),
                "repo": (ev.get("repo") or {}).get("name"),
                "created_at": ev.get("created_at"),
            }
            for ev in events[:10]
        ]

        top_repos = [
            {
                "name": r.get("name"),
                "stars": int(r.get("stargazers_count", 0) or 0),
                "language": r.get("language"),
                "html_url": r.get("html_url"),
                "description": r.get("description"),
            }
            for r in sorted(repos, key=lambda r: int(r.get("stargazers_count", 0) or 0), reverse=True)[:5]
        ]

        return GitHubProfile(
            username=username,
            name=user.get("name"),
            avatar_url=user.get("avatar_url"),
            bio=user.get("bio"),
            company=user.get("company"),
            location=user.get("location"),
            blog=user.get("blog"),
            public_repos=int(user.get("public_repos", 0)),
            followers=int(user.get("followers", 0)),
            following=int(user.get("following", 0)),
            total_stars=total_stars,
            total_forks=total_forks,
            languages=languages,
            recent_activity=recent_activity,
            orgs=orgs or [],
            top_repos=top_repos,
        )

    def analyze_stackoverflow_profile(
        self, 
        user_id: str, 
        target_role: str = "Developer", 
        region: str = "Global"
    ) -> StackOverflowProfile:
        """Analyze StackOverflow profile using official StackExchange API"""
        if not user_id or not user_id.strip():
            raise ValueError("StackOverflow user ID is required")

        base_url = "https://api.stackexchange.com/2.3"
        
        try:
            users = self._stackexchange_request(f"{base_url}/users/{user_id}")
            if not users:
                raise ValueError(f"StackOverflow user '{user_id}' not found")
            
            user = users[0]
            
            answers = self._stackexchange_request(
                f"{base_url}/users/{user_id}/answers",
                params={"pagesize": 100, "order": "desc", "sort": "activity"}
            )
            
            questions = self._stackexchange_request(
                f"{base_url}/users/{user_id}/questions",
                params={"pagesize": 100, "order": "desc", "sort": "activity"}
            )
            
            top_answer_tags = self._stackexchange_request(
                f"{base_url}/users/{user_id}/top-answer-tags"
            )
            
            top_question_tags = self._stackexchange_request(
                f"{base_url}/users/{user_id}/top-question-tags"
            )

        except ValueError:
            raise
        except Exception as e:
            raise RuntimeError(f"StackExchange API error: {str(e)}")

        accepted_count = sum(1 for a in answers if isinstance(a, dict) and a.get("is_accepted"))
        accepted_rate = None
        if answers and len(answers) > 0:
            accepted_rate = round((accepted_count / len(answers)) * 100.0, 1)

        top_tags = [
            {
                "tag_name": t.get("tag_name"),
                "answer_count": t.get("answer_count"),
                "answer_score": t.get("answer_score"),
            }
            for t in top_answer_tags[:10]
        ]

        top_q_tags = [
            {
                "tag_name": t.get("tag_name"),
                "question_count": t.get("question_count"),
                "question_score": t.get("question_score"),
            }
            for t in top_question_tags[:10]
        ]

        recent_questions = [
            {
                "title": q.get("title"),
                "score": q.get("score"),
                "link": q.get("link"),
                "creation_date": q.get("creation_date"),
            }
            for q in questions[:5]
        ]

        recent_answers = [
            {
                "answer_id": a.get("answer_id"),
                "question_id": a.get("question_id"),
                "score": a.get("score"),
                "creation_date": a.get("creation_date"),
                "link": f"https://stackoverflow.com/a/{a.get('answer_id')}" if a.get("answer_id") else None,
            }
            for a in answers[:5]
        ]

        return StackOverflowProfile(
            user_id=str(user_id),
            display_name=user.get("display_name"),
            reputation=int(user.get("reputation", 0)),
            badge_counts=user.get("badge_counts", {}) or {},
            profile_image=user.get("profile_image"),
            location=user.get("location"),
            website_url=user.get("website_url"),
            about_me=user.get("about_me"),
            view_count=user.get("view_count"),
            creation_date=self._format_timestamp(user.get("creation_date")),
            last_access_date=self._format_timestamp(user.get("last_access_date")),
            answers=len(answers),
            questions=len(questions),
            accepted_answer_rate=accepted_rate,
            top_tags=top_tags,
            top_question_tags=top_q_tags,
            recent_questions=recent_questions,
            recent_answers=recent_answers,
        )

    def _github_request(
        self, 
        url: str, 
        headers: Dict[str, str], 
        params: Optional[Dict[str, Any]] = None
    ) -> Any:
        """Make authenticated request to GitHub API with proper error handling"""
        response = requests.get(url, headers=headers, params=params, timeout=30)
        
        if response.status_code == 404:
            raise ValueError("GitHub user not found")
        
        if response.status_code == 403:
            if "rate limit" in response.text.lower():
                raise RuntimeError(
                    "GitHub API rate limit exceeded. "
                    "Set GITHUB_TOKEN environment variable for higher limits."
                )
            raise RuntimeError(f"GitHub API forbidden: {response.text}")
        
        if response.status_code >= 400:
            raise RuntimeError(f"GitHub API error {response.status_code}: {response.text}")
        
        try:
            return response.json()
        except ValueError:
            raise RuntimeError("GitHub API returned invalid JSON response")

    def _stackexchange_request(
        self, 
        url: str, 
        params: Optional[Dict[str, Any]] = None
    ) -> List[Any]:
        """Make request to StackExchange API with proper error handling"""
        request_params = {"site": "stackoverflow"}
        
        if params:
            request_params.update(params)
        
        if self.stackexchange_key:
            request_params["key"] = self.stackexchange_key
        
        response = requests.get(url, params=request_params, timeout=30)
        
        if response.status_code >= 400:
            raise RuntimeError(f"StackExchange API error {response.status_code}: {response.text}")
        
        try:
            data = response.json()
        except ValueError:
            raise RuntimeError("StackExchange API returned invalid JSON response")
        
        return data.get("items", [])

    def _format_timestamp(self, timestamp: Optional[int]) -> Optional[str]:
        """Convert Unix timestamp to ISO format"""
        if not timestamp:
            return None
        return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()

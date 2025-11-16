from __future__ import annotations
import os
import re
import math
import time
import json
import textwrap
from dataclasses import dataclass, asdict
from typing import Any, Dict, List, Optional, Tuple, Iterable, Union
import logging

from dotenv import load_dotenv

try:
    import google.generativeai as genai
    GEMINI_AVAILABLE = True
except Exception:
    genai = None
    GEMINI_AVAILABLE = False

# Optional, improves DX if available (module works without it)
try:
    from pydantic import BaseModel, Field, ValidationError
    HAS_PYDANTIC = True
except Exception:
    HAS_PYDANTIC = False
    BaseModel = object  # type: ignore
    Field = lambda *a, **k: None  # type: ignore

# Environment & defaults
load_dotenv()

DEFAULT_GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash-exp")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

# Utilities

def _approx_token_count(text: str) -> int:
    """Very rough token approximation (~4 chars/token)."""
    return max(1, math.ceil(len(text) / 4))

def _escape_braces(text: str) -> str:
    """Avoid str.format swallowing curly braces from user content."""
    return text.replace("{", "{{").replace("}", "}}")

def _flatten(value: Any, prefix: str = "") -> List[str]:
    """Turn nested structures into bulleted lines."""
    lines: List[str] = []
    if isinstance(value, dict):
        for k, v in value.items():
            key = f"{prefix}{k}"
            if isinstance(v, (dict, list, tuple)):
                lines.append(f"- {key}:")
                lines.extend(_flatten(v, prefix="  "))
            else:
                lines.append(f"- {key}: {v}")
    elif isinstance(value, (list, tuple, set)):
        for item in value:
            if isinstance(item, (dict, list, tuple)):
                lines.extend(_flatten(item, prefix=prefix))
            else:
                lines.append(f"- {prefix}{item}")
    else:
        lines.append(f"- {prefix}{value}")
    return lines

def _bulletize(value: Any) -> str:
    return "\n".join(_flatten(value)) if isinstance(value, (dict, list, tuple)) else str(value or "")

def _extract_years_of_experience(text: str) -> Optional[int]:
    """
    Very light heuristic: look for patterns like 'X years' or infer span between year ranges.
    Returns None if uncertain.
    """
    years_match = re.findall(r"(\d{1,2})\s*\+?\s*years", text, flags=re.I)
    if years_match:
        try:
            vals = [int(x) for x in years_match]
            return max(vals)
        except Exception:
            pass

    # Year span heuristic (e.g., 2016–2024)
    years = [int(y) for y in re.findall(r"(20\d{2}|19\d{2})", text)]
    if len(years) >= 2:
        span = max(years) - min(years)
        if 0 < span <= 40:
            return span
    return None

def _top_counts(items: Iterable[str], limit: int = 5) -> List[str]:
    counts: Dict[str, int] = {}
    for x in items:
        key = (x or "").strip()
        if not key:
            continue
        counts[key] = counts.get(key, 0) + 1
    return sorted(counts.keys(), key=lambda k: counts[k], reverse=True)[:limit]

def _extract_bullets_from_section(md: str, header_keywords: List[str]) -> List[str]:
    """Find bullets under a header matching any of header_keywords."""
    bullets: List[str] = []
    lines = md.splitlines()
    capture = False
    for i, line in enumerate(lines):
        # Start of a section?
        if re.match(r"^\s{0,3}#{1,6}\s+", line):
            h = re.sub(r"^\s{0,3}#{1,6}\s+", "", line).strip().lower()
            capture = any(k in h for k in header_keywords)
            continue
        if capture:
            if re.match(r"^\s{0,3}#{1,6}\s+", line):  # next header
                break
            if re.match(r"^\s*[-•*]\s+", line):
                bullets.append(re.sub(r"^\s*[-•*]\s+", "", line).strip())
    # Also collect simple dash lines not under headers if doc is short
    if not bullets and len(lines) < 80:
        bullets = [re.sub(r"^\s*[-•*]\s+", "", l).strip()
                   for l in lines if re.match(r"^\s*[-•*]\s+", l)]
    return [b for b in bullets if b]


def _synthesize_action_plan_from_signals(signals: Dict[str, Any], min_items: int = 5) -> List[str]:
    """Create a pragmatic 5-8 item action plan from extracted resume signals.
    This is used when the LLM output doesn't include explicit action bullets.
    """
    yrs = signals.get("experience_years", 0) or 0
    skills = [s for s in (signals.get("skills") or [])][:8]
    roles = [r for r in (signals.get("target_roles") or [])][:3]

    plan: List[str] = []

    # Prioritize portfolio and measurable outcomes
    if yrs < 2:
        plan.append("Build and publish 1 portfolio project demonstrating end-to-end skills (deploy or host a demo).")
        plan.append("Complete a low-cost targeted course on a top skill and add the certificate to your profile.")
    else:
        plan.append("Add quantified metrics to 2–3 recent role bullets (e.g., improved X by Y%).")
        plan.append("Open-source: contribute a fix or feature to a relevant repo to show impact.")

    # Skill-focused items
    if skills:
        plan.append(f"Create a short case study showcasing {skills[0]} applied to a real problem.")
    else:
        plan.append("Identify 1–2 in-demand skills for your target role and start a focused learning plan.")

    # Applications & networking
    plan.append("Apply to 8–12 targeted roles with tailored CVs and 1-line role-specific notes.")
    plan.append("Request 3 informational interviews with practitioners in your target companies/roles.")

    # Visibility & practice
    plan.append("Publish one short technical write-up or demo to increase discoverability.")
    plan.append("Practice behavioral and technical interview drills twice weekly for 4 weeks.")

    # Trim/pad to requested length
    plan = plan[:8]
    if len(plan) < min_items:
        extras = [
            "Refresh LinkedIn + resume with keywords and quantified outcomes.",
            "Contribute to a community project or mentorship forum to build connections.",
        ]
        for e in extras:
            if len(plan) >= min_items:
                break
            plan.append(e)

    return plan

# Resume parsing helper (lightweight, no LLM)

def _extract_resume_signals(resume_text: str) -> Dict[str, Any]:
    """
    Lightweight signals extractor for a free-form CV.
    - Pulls skills (from 'Skills' section and inline patterns)
    - Derives years of experience (heuristic)
    - Pulls locations, languages, education, certifications
    - Detects target roles if present
    - Everything is best-effort & safe: unknowns -> 'Not specified'
    """
    text = resume_text or ""
    lines = [l.strip() for l in text.splitlines() if l.strip()]

    # experience
    years = _extract_years_of_experience(text) or 0

    # location(s)
    loc_candidates = re.findall(
        r"(?:location|based in|resides in)\s*[:\-]?\s*([A-Za-z\s,]+)|([A-Za-z]+,\s*[A-Za-z]+)",
        text, flags=re.I
    )
    locations = []
    for a, b in loc_candidates:
        v = (a or b or "").strip(" ,")
        if v and v not in locations and len(v.split()) <= 5:
            locations.append(v)
    locations = locations[:3]

    # languages (spoken)
    lang_match = re.search(r"(languages?|linguistic skills)\s*[:\-]\s*(.+)", text, flags=re.I)
    languages: List[str] = []
    if lang_match:
        languages = [s.strip() for s in re.split(r"[•\-\u2022,/;]|and", lang_match.group(2)) if s.strip()]
    languages = [l for l in languages if len(l) <= 30][:6]

    # education (very coarse)
    edu = re.findall(r"(BSc|BS|BA|MSc|MS|MA|MBA|PhD|Doctorate|Diploma)[^,\n]*", text, flags=re.I)
    education = list(dict.fromkeys([e.strip() for e in edu]))[:5]

    # certifications
    certs = re.findall(r"(Certification|Certificate|Cert\.?)\s*[:\-]?\s*([^\n,;]+)", text, flags=re.I)
    certifications = list(dict.fromkeys([c[1].strip() for c in certs if c[1].strip()]))[:8]

    # skills
    skills: List[str] = []
    # Section-based extraction
    sec = re.split(r"(?i)^\s*(skills?|technical skills?|competencies)\s*$", text, maxsplit=1, flags=re.M)
    if len(sec) >= 3:
        after = sec[2][:1000]  # first chunk after header
        skills += [re.sub(r"^[\-\*\u2022]\s*", "", s).strip()
                   for s in re.split(r"[\n,;/]", after) if len(s.strip()) <= 40]
    # Inline tech keywords (common stacks; extend as needed)
    inline_hits = re.findall(
        r"\b(Python|Java|C\+\+|C#|JavaScript|TypeScript|Node\.js|React|Angular|Vue|Django|Flask|Spring|SQL|NoSQL|PostgreSQL|MySQL|MongoDB|Docker|Kubernetes|AWS|GCP|Azure|Linux|Git|CI/CD|TensorFlow|PyTorch|NLP|Cybersecurity|Network|SIEM|SOC|Penetration Testing|DevOps)\b",
        text, flags=re.I
    )
    skills += inline_hits
    # normalize + dedupe
    skills = [re.sub(r"\s+", " ", s).strip().title() for s in skills if s.strip()]
    skills = list(dict.fromkeys(skills))[:40]

    # target roles (if CV mentions them)
    role_hits = re.findall(r"(Target Role|Objective|Seeking|Open To)\s*[:\-]\s*([^\n]+)", text, flags=re.I)
    target_roles = [h[1].strip() for h in role_hits if h[1].strip()]
    # also infer from headings like "Professional Summary – Data Analyst"
    heading_role = re.findall(r"(?i)summary\s*[–\-:]\s*([A-Za-z \/]*)", text[:400])
    if heading_role:
        target_roles += [heading_role[0].strip()]
    target_roles = [r for r in [t.title() for t in target_roles] if r][:5]

    # Public contact / PII: detect (for privacy note only; do not return values)
    has_phone = bool(re.search(r"\+?\d[\d\s\-\(\)]{7,}\d", text))
    has_email = bool(re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", text))

    return {
        "experience_years": years,
        "skills": skills,
        "locations": locations or ["Not specified"],
        "languages": languages or ["Not specified"],
        "education": education or ["Not specified"],
        "certifications": certifications or [],
        "target_roles": target_roles or ["Not specified"],
        "contains_contact_info": has_phone or has_email,
    }

# Data models (optional)
class AggregatedData(BaseModel if HAS_PYDANTIC else object):  # type: ignore
    total_skills: int = 0
    key_skills: List[str] = []
    experience_years: int = 0
    interview_score: float = 0
    top_strengths: List[str] = []
    areas_for_improvement: List[str] = []
    total_jobs_found: int = 0
    top_matching_roles: List[str] = []
    target_regions: List[str] = []
    average_market_alignment: float = 0
    platforms_analyzed: List[str] = []
    github_repos: int = 0
    stackoverflow_reputation: int = 0
    community_engagement: str = "none"
    overall_career_score: int = 0
    career_readiness_level: str = "beginner"

class AggregateReport(BaseModel if HAS_PYDANTIC else object):  # type: ignore
    report_text: str = ""
    aggregated_data: AggregatedData = AggregatedData()  # type: ignore
    recommendations: List[str] = []
    skill_gaps: List[str] = []
    career_paths: List[str] = []
    regional_insights: Dict[str, Any] = {}

@dataclass
class GeminiConfig:
    api_key: Optional[str] = GEMINI_API_KEY
    model: str = DEFAULT_GEMINI_MODEL
    temperature: float = 0.4
    top_p: float = 0.95
    top_k: int = 40
    max_output_tokens: int = 2048
    # Safety settings are optional; keep defaults unless you need to override.

class GeminiClient:
    def __init__(self, config: Optional[GeminiConfig] = None):
        self.config = config or GeminiConfig()
        if not GEMINI_AVAILABLE:
            raise RuntimeError("google-generativeai not installed. `pip install google-generativeai`")
        if not self.config.api_key:
            raise RuntimeError("Gemini not configured. Set GEMINI_API_KEY in your environment.")
        genai.configure(api_key=self.config.api_key)

    def generate(
        self,
        prompt: str,
        *,
        model: Optional[str] = None,
        temperature: Optional[float] = None,
        top_p: Optional[float] = None,
        top_k: Optional[int] = None,
        max_output_tokens: Optional[int] = None,
        retries: int = 3,
        initial_backoff: float = 0.8,
        request_timeout: int = 60,
    ) -> str:
        """Robust text generation with retries and flexible config."""
        mdl = model or self.config.model
        generation_config = {
            "temperature": temperature if temperature is not None else self.config.temperature,
            "top_p": top_p if top_p is not None else self.config.top_p,
            "top_k": top_k if top_k is not None else self.config.top_k,
            "max_output_tokens": max_output_tokens if max_output_tokens is not None else self.config.max_output_tokens,
        }

        last_err = None
        for attempt in range(1, retries + 1):
            try:
                model_obj = genai.GenerativeModel(mdl)
                response = model_obj.generate_content(
                    prompt,
                    generation_config=generation_config,
                    request_options={"timeout": request_timeout},
                )
                # Prefer response.text when available
                if hasattr(response, "text") and response.text:
                    return response.text.strip()

                # Fallback: search candidates/parts
                if getattr(response, "candidates", None):
                    for cand in response.candidates:
                        content = getattr(cand, "content", None)
                        if content and getattr(content, "parts", None):
                            for part in content.parts:
                                txt = getattr(part, "text", None)
                                if txt:
                                    return txt.strip()
                raise RuntimeError("No text content found in Gemini response.")
            except Exception as e:
                last_err = e
                if attempt == retries:
                    break
                time.sleep(initial_backoff * (2 ** (attempt - 1)))
        raise RuntimeError(f"Gemini call failed after {retries} attempts: {last_err}")

class _LocalFallbackGenerator:
    """
    Minimal deterministic generator used when Gemini is unavailable.
    Produces a short, structured report using extracted signals and aggregated inputs.
    This keeps the API usable in development and provides clear, honest outputs.
    """
    def generate_from_signals(self, signals: Dict[str, Any], resume: str = "") -> str:
        lines: List[str] = []
        name_snapshot = []
        yrs = signals.get("experience_years") or 0
        skills = signals.get("skills") or []
        roles = signals.get("target_roles") or ["Not specified"]

        # Snapshot
        lines.append("### Snapshot")
        lines.append(f"Profile: {roles[0]} - approximately {yrs} years experience.")
        if skills:
            lines.append(f"Top skills: {', '.join(skills[:6])}.")
        lines.append("")

        # Regional job market (generic)
        lines.append("### Regional Job-Market Fit")
        lines.append("Accessible sources: local job boards, remote-friendly listings, NGOs and startup roles when relevant.")
        lines.append("")

        # Strengths
        lines.append("### Strengths")
        for s in (skills[:6] or ["Communication"]):
            lines.append(f"- {s}")
        lines.append("")

        # Areas for growth
        lines.append("### Areas for Growth")
        if yrs < 2:
            lines.append("- Gain more hands-on project experience and publish a small portfolio.")
        else:
            lines.append("- Add quantified outcomes (metrics) to recent role descriptions.")
        lines.append("")

        # Action plan
        lines.append("### Action Plan (next 30–60 days)")
        lines.extend([
            "- Complete one targeted low-cost course on a top missing skill.",
            "- Build or update a portfolio project demonstrating end-to-end work.",
            "- Tailor resume bullets to include metrics and keywords for target roles.",
            "- Apply to 10 targeted roles with tailored CVs and cover notes.",
            "- Reach out to practitioners for 3 informational interviews."
        ])
        lines.append("")

        # Ethical note
        lines.append("### Ethical & Privacy Notes")
        lines.append("- Avoid posting sensitive personal data publicly; share work samples instead.")
        lines.append("- Use official APIs and respect platform terms when showcasing contributions.")

        return "\n".join(lines)

    def generate_from_aggregate(self, agg: Dict[str, Any], resume_summary: Any, interview_profile: Any, github: Any, stackoverflow: Any, job_market: Any) -> str:
        # Short, templated aggregated report
        parts: List[str] = []
        parts.append("### Snapshot")
        parts.append(f"Overall career score: {agg.get('overall_career_score', 0)} ({agg.get('career_readiness_level','unknown')}).")
        parts.append("")
        parts.append("### Strengths")
        for s in (agg.get('top_strengths') or [])[:6]:
            parts.append(f"- {s}")
        if not agg.get('top_strengths'):
            parts.append("- Solid foundational skills identified; consider adding more public work.")
        parts.append("")
        parts.append("### Action Plan")
        parts.extend([
            "- Focus on 1–2 high-impact skills and produce demonstrable work.",
            "- Add quantified outcomes to resume entries.",
            "- Engage with 1–2 community projects to increase visibility.",
        ])
        return "\n".join(parts)

# Public API
def create_report(
    resume_text: str,
    *,
    client: Optional[GeminiClient] = None,
    model: Optional[str] = None,
    temperature: float = 0.35,
    language: str = "en",
    region_hint: str = "Sub-Saharan Africa & MENA",
    return_json: bool = False,
) -> Union[str, Dict[str, Any]]:
    """
    Generate a career insights report from a single CV, aligned with inclusive,
    region-aware goals (SSA/MENA), fairness-by-design, and privacy-awareness.

    Returns:
        str  -> formatted report text (default)
        dict -> {"report_text": str, "extracted": {...}, "meta": {...}} if return_json=True
    """
    # Try to use Gemini if available; otherwise fall back to a local generator
    local_gen = _LocalFallbackGenerator()
    use_local = False
    if not client:
        try:
            client = GeminiClient()
        except Exception as e:
            logging.getLogger(__name__).warning(f"Gemini client not available: {e}. Falling back to local generator.")
            use_local = True

    resume = (resume_text or "").strip()
    signals = _extract_resume_signals(resume)

    # Light guard: chunk if extremely long
    token_est = _approx_token_count(resume)
    if token_est > 12000:
        paras = re.split(r"\n\s*\n", resume)
        chunks: List[str] = []
        buf: List[str] = []
        count = 0
        for p in paras:
            t = _approx_token_count(p)
            if count + t > 9000 and buf:
                chunks.append("\n\n".join(buf))
                buf, count = [p], t
            else:
                buf.append(p)
                count += t
        if buf:
            chunks.append("\n\n".join(buf))
        resume_payload = "You will see the resume in multiple parts. Synthesize across all parts.\n\n" + "\n\n".join(
            [f"--- Resume part {i+1} ---\n{_escape_braces(c)}" for i, c in enumerate(chunks)]
        )
    else:
        resume_payload = f"Resume:\n{_escape_braces(resume)}"

    # System instructions with SSA/MENA, fairness & privacy emphasis
    system_instructions = textwrap.dedent(f"""
    You are a career strategist building an inclusive future of work.
    Write in {language}. Be concise, practical, and bias-aware.
    Never invent achievements; if data is missing, state "Not specified".
    Optimize for ATS (clear keywords, quantified outcomes) and access constraints
    common in {region_hint} (limited bandwidth, certificate affordability, local job boards).
    Provide advice that respects privacy and avoids recommending risky data sharing.
    """)

    prompt = f"""{system_instructions}

Use the extracted signals to ground your analysis:

[Extracted Signals]
- Experience years: {signals['experience_years']}
- Skills (top 20): {', '.join(signals['skills'][:20]) or 'Not specified'}
- Target roles: {', '.join(signals['target_roles'])}
- Education: {', '.join(signals['education'])}
- Certifications: {', '.join(signals['certifications']) or 'None listed'}
- Languages: {', '.join(signals['languages'])}
- Locations: {', '.join(signals['locations'])}
- Contact info present in CV: {"Yes" if signals["contains_contact_info"] else "No"} (do not repeat any PII)

{resume_payload}

Create a **Career Insights Report** using exactly these sections:

### Snapshot
- 2–3 sentences summarizing profile, target roles, and immediate positioning.

### Regional Job-Market Fit ({region_hint})
- Role-market fit and accessible job sources (local boards, remote-friendly firms, NGOs, startups).
- Note visa/remote considerations ONLY if relevant; keep brief.

### Strengths
- Bullet points with concrete skills & outcomes (prioritize ATS keywords from the CV).

### Areas for Growth
- Specific gaps to close for the target roles (skills, tools, proof-of-work, language).

### Action Plan (next 30–60 days)
- 5–8 high-impact actions (learning resources with low/no cost options, portfolio ideas, networking tactics).
- Keep bullets short; each action must be verifiable and realistic.

### Ethical & Privacy Notes
- 2 bullets on safe sharing, data minimization, and avoiding bias amplification.

Keep the tone supportive, avoid fluff, and do not expose any personal contact data.
"""

    if use_local:
        report_text = local_gen.generate_from_signals(signals, resume)
    else:
        report_text = client.generate(prompt, model=model, temperature=temperature)

    if not return_json:
        return report_text

    return {
        "report_text": report_text,
        "extracted": signals,
        "meta": {
            "region_hint": region_hint,
            "language": language,
            "ats_keywords": signals["skills"][:20],
        },
    }

def create_aggregate_report(payload: Dict[str, Any], *, client: Optional[GeminiClient] = None) -> Dict[str, Any]:
    """
    Generate a comprehensive career insights report from multiple sources.
    Returns a structured dict with report text and aggregated metrics.
    """
    # Prefer the remote Gemini client when configured; otherwise use local fallback
    _local = _LocalFallbackGenerator()
    use_local = False
    if not client:
        try:
            client = GeminiClient()
        except Exception as e:
            logging.getLogger(__name__).warning(f"Gemini client not available: {e}. Falling back to local generator for aggregate report.")
            use_local = True

    resume_summary = payload.get("resume_summary")
    interview_profile = payload.get("interview_profile")
    footprints = payload.get("footprints", {}) or {}
    job_market = payload.get("job_market")

    github_data = footprints.get("github", {}) or {}
    stackoverflow_data = footprints.get("stackoverflow", {}) or {}

    # ---- Aggregated metrics ---------------------------------------------------
    agg = {
        "total_skills": 0,
        "key_skills": [],
        "experience_years": 0,
        "interview_score": 0.0,
        "top_strengths": [],
        "areas_for_improvement": [],
        "total_jobs_found": 0,
        "top_matching_roles": [],
        "target_regions": [],
        "average_market_alignment": 0.0,
        "platforms_analyzed": [],
        "github_repos": 0,
        "stackoverflow_reputation": 0,
        "community_engagement": "none",
        "overall_career_score": 0,
        "career_readiness_level": "beginner",
    }

    # Resume-derived skills & experience
    if isinstance(resume_summary, dict):
        ks = list({*(resume_summary.get("keySkills") or []), *(resume_summary.get("skills") or [])})
        agg["key_skills"] = [s for s in ks if isinstance(s, str)]
        agg["total_skills"] = len(agg["key_skills"])
        # Try experience from structured field; else infer from free text
        exp = resume_summary.get("experienceYears")
        if isinstance(exp, (int, float)) and exp >= 0:
            agg["experience_years"] = int(exp)
        else:
            text_blob = " ".join([str(v) for v in resume_summary.values() if isinstance(v, str)])
            inferred = _extract_years_of_experience(text_blob)
            if inferred:
                agg["experience_years"] = inferred

    # Interview
    if isinstance(interview_profile, dict):
        agg["interview_score"] = float(interview_profile.get("profile_score", 0) or 0)
        agg["top_strengths"] = list((interview_profile.get("top_strengths") or [])[:5])
        agg["areas_for_improvement"] = list((interview_profile.get("areas_for_improvement") or [])[:5])

    # Job market
    if isinstance(job_market, dict):
        jobs = job_market.get("jobs") or []
        agg["total_jobs_found"] = int(len(jobs))
        if jobs:
            roles = [str(job.get("title", "")).strip() for job in jobs]
            agg["top_matching_roles"] = _top_counts(roles, limit=5)
            alignments = [float(job.get("market_alignment")) for job in jobs if job.get("market_alignment") is not None]
            if alignments:
                agg["average_market_alignment"] = round(sum(alignments) / max(1, len(alignments)), 2)
        region = job_market.get("region")
        if region:
            agg["target_regions"] = [region]

    # Public footprints
    if github_data:
        agg["platforms_analyzed"].append("github")
        agg["github_repos"] = int(github_data.get("public_repos", 0) or 0)
    if stackoverflow_data:
        agg["platforms_analyzed"].append("stackoverflow")
        agg["stackoverflow_reputation"] = int(stackoverflow_data.get("reputation", 0) or 0)

    # Scoring (normalized & capped)
    score = 0.0
    score += min(20, agg["total_skills"] * 1.5)  # up to 20
    score += min(15, max(0, agg["experience_years"]) * 1.0)  # up to 15
    score += min(25, (agg["interview_score"] / 100) * 25)  # up to 25
    score += min(15, agg["github_repos"] * 0.75)  # up to 15
    score += min(10, (agg["stackoverflow_reputation"] / 200))  # up to 10
    score += min(15, agg["total_jobs_found"] / 2)  # up to 15
    agg["overall_career_score"] = int(round(min(100.0, score)))

    if agg["overall_career_score"] >= 80:
        agg["career_readiness_level"] = "expert"
    elif agg["overall_career_score"] >= 60:
        agg["career_readiness_level"] = "advanced"
    elif agg["overall_career_score"] >= 40:
        agg["career_readiness_level"] = "intermediate"
    else:
        agg["career_readiness_level"] = "beginner"

    # ---- Prompt ---------------------------------------------------------------
    prompt = textwrap.dedent("""
    You are an expert career strategist. Create a concise, action-oriented Career Insights Report
    synthesizing the provided sources. Use clear headings, short paragraphs, and bullet points. Avoid fluff.

    Include these sections:
    ### Snapshot
    - One-paragraph overview of candidate strengths and target roles.

    ### Public Footprint Highlights
    - Summarize notable contributions/activities across GitHub and StackOverflow.

    ### Strengths
    - Concrete skills, achievements, and differentiators.

    ### Areas for Growth
    - Gaps to close for target roles. Keep constructive and specific.

    ### Job Market Readiness (Region-aware)
    - Brief on role-market fit and region considerations from job data.

    ### Action Plan (next 30-60 days)
    - 5–8 specific, high-impact actions (learning, projects, networking, certifications).

    ---
    Resume summary:
    {resume_summary}

    Interview profile:
    {interview_profile}

    GitHub:
    {github}

    StackOverflow:
    {stackoverflow}

    Job market:
    {job_market}

    Report:
    """).format(
        resume_summary=_escape_braces(resume_summary if isinstance(resume_summary, str) else _bulletize(resume_summary or {})),
        interview_profile=_escape_braces(_bulletize(interview_profile or {})),
        github=_escape_braces(_bulletize(github_data)),
        stackoverflow=_escape_braces(_bulletize(stackoverflow_data)),
        job_market=_escape_braces(_bulletize(job_market or {})),
    )

    # ---- Call model -----------------------------------------------------------
    try:
        if use_local:
            report_text = _local.generate_from_aggregate(agg, resume_summary, interview_profile, github_data, stackoverflow_data, job_market)
        else:
            report_text = client.generate(prompt, temperature=0.35)
    except Exception as e:
        # Fail-soft with an informative message and still return metrics
        report_text = f"Error generating report: {e}"

    # ---- Post-process: extract lists -----------------------------------------
    # Try to extract an action plan/recommendations from the model output
    recommendations = _extract_bullets_from_section(report_text, ["action plan", "recommendations", "next steps", "action items"]) or []
    skill_gaps = _extract_bullets_from_section(report_text, ["areas for growth", "gaps", "improvement"]) or []

    # If the model did not produce a clear action plan, synthesize one deterministically
    if not recommendations:
        # Build a lightweight signals dict from aggregate metrics to synthesize a plan
        signals_for_agg = {
            "experience_years": agg.get("experience_years", 0),
            "skills": agg.get("key_skills", []) or [],
            "target_roles": agg.get("top_matching_roles", []) or [],
        }
        recommendations = _synthesize_action_plan_from_signals(signals_for_agg, min_items=6)
    else:
        # If model returned fewer than 5 items, pad with synthesized suggestions
        if len(recommendations) < 5:
            signals_for_agg = {
                "experience_years": agg.get("experience_years", 0),
                "skills": agg.get("key_skills", []) or [],
                "target_roles": agg.get("top_matching_roles", []) or [],
            }
            pad = _synthesize_action_plan_from_signals(signals_for_agg, min_items=6)
            # add items not already present
            for p in pad:
                if p not in recommendations:
                    recommendations.append(p)
                if len(recommendations) >= 8:
                    break

    result: Dict[str, Any] = {
        "report_text": report_text.strip(),
        "aggregated_data": agg,
        "recommendations": recommendations[:8],
        "skill_gaps": skill_gaps[:8],
        "career_paths": [],
        "regional_insights": {
            "target_region": (agg["target_regions"][0] if agg["target_regions"] else "Global"),
            "market_demand": "Moderate to High" if agg["total_jobs_found"] > 10 else "Emerging",
            "remote_opportunities": agg["total_jobs_found"],
        },
    }

    # Validate shape when Pydantic is available (nice-to-have)
    if HAS_PYDANTIC:
        try:
            # round-trip through model ensures stability
            modelled = AggregateReport(**{
                **result,
                "aggregated_data": AggregatedData(**result["aggregated_data"]),
            })
            return json.loads(modelled.model_dump_json())  # type: ignore[attr-defined]
        except Exception:
            # Fallback to raw result if validation fails (should be rare)
            return result
    return result

def create_strategic_career_plan(all_insights: Dict[str, Any]) -> Dict[str, Any]:
    """
    Placeholder kept for API compatibility.
    Consider wiring this to generate a 30/60/90 plan based on `create_aggregate_report`.
    """
    return {
        "current_position_analysis": None,
        "target_role_gap_analysis": None,
        "30_60_90_day_plan": None,
        "skill_development_roadmap": None,
        "regional_market_strategy": None,
        "networking_action_plan": None,
        "progress_metrics": None
    }

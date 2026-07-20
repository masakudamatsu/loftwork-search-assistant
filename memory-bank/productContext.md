# Product Context

## Core Purpose
A NotebookLM-like research assistant for the Loftwork corporate website (`loftwork.com`). Instead of manually navigating a 14-year archive of client project pages, staff insight articles, news, and company pages across three languages (Japanese, English, Traditional Chinese), users ask natural-language questions and get synthesized, cited answers drawn from across the whole site in a single conversation.

## Problem Solved
Loftwork's site has a massive number of pages accumulated over 14 years, split across three language versions (`/jp/`, `/en/`, `/tc/` path prefixes on the same domain). There is no unified way for a visitor to discover relevant content — they'd have to know which section (Work, How/Findings, News, Who, Company Profile, Events, Careers) and which language path to search in. This tool provides a single conversational interface across the entire domain and all three languages at once.

## Target Users
1. **Potential clients** researching how Loftwork manages projects and what kinds of work they've done.
2. **Prospective hires** (creative professionals) researching Loftwork before applying to open roles.

## User Experience Goals
- **Conversational Search:** Natural-language questions, not keyword search; synthesized answers, not a list of links.
- **Accurate, Cited Answers with Dates:** Responses are grounded in page content and cite the source URL along with the page's publication date (falling back to `(n.d.)` for undated pages — expected to be common outside Work/How/News, e.g. Company Profile, Careers).
- **Recency-Aware Answers:** When sources conflict, the LLM prefers the more recently dated page.
- **Cross-Language Synthesis:** A question asked in one language may be answered using source pages written in any of the three languages — retrieval is not restricted to the query's language (decision made 2026-07-20; enabled by `bge-m3`'s cross-lingual embedding space).
- **Contextual Follow-ups:** The chatbot maintains conversation history for natural follow-up questions.
- **Full-Site Coverage:** All sections of the domain are in scope (decision made 2026-07-20) — Work, How/Findings, News, Who/People, Company Profile, Where, Events, Careers — not just "article-like" content, per the literal scope in `projectbrief.md`.

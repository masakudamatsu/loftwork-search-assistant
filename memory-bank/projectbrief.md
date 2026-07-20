# Project Brief

## Overview

Building __Loftwork Search Assistant__, a NotebookLM-like web application to search **all the pages** hosted under https://loftwork.com (including Japanese, English, and Taiwanese pages).

## Purpose of this project

The website of a Japanese design agency called Loftwork, hosted at https://loftwork.com, has a massive number of pages in three languages, for example, those pages on all the client projects the agency has been involved in the past 14 years and those pages on insights shared by the agency staff members about project management, spatial design, UX design, and so forth. Consequently, it is very difficult for site visitors to discover the kind of contents that interest themselves.

__Loftwork Search Assistant__ allows the user to ask natural-language questions about Loftwork and to get answers synthesized from pages across the whole website (including all the three languages), with citations and publication dates. For more information, they can click citations to visit source pages. This way, the contents of the website is more discoverable for those users who do not spend a lot of time navigating across many pages.

## Core Features

- The user can enter question sentences, rather than keywords, to search across the whole Loftwork website, just like they do on NotebookLM for selected documents.
- Search results are given in sentences with links to the source articles as citations, including each article's **publication date**, just like NotebookLM does.
- When sources contradict each other, the LLM prefers the more recent pages. More recent articles are generally weighted higher when selecting relevant sources.
- The user can ask follow-up questions to have an extended conversation. To maintain context for these follow-ups, the application sends the entire chat history with each new message, leveraging the large context window of the selected language model.
- The application crawls all the pages under the domain of `loftwork.com`.
- During ingestion, each page's **publication date** is extracted and stored alongside its content in the vector database.
- The application respects `robots.txt` to skip pages marked as off-limits.
- The crawler handles JavaScript-injected content of webpages, not just static HTML.
- The application updates its information sources periodically via a scheduled cron job. To ensure efficiency and minimize cost, this update process uses a multi-step filtering strategy:
  1. **Date Check**: The system first checks the `Last-Modified` HTTP header or relevant `<meta>` tags for each webpage. If the date is unchanged, the page is skipped.
  2. **Content Checksum**: For pages with a new or missing date, the system downloads the page content and calculates a checksum (a unique digital hash). This hash is compared against the previously stored hash for that page.
  3. **Re-embedding**: Only if the content checksum has changed does the system proceed with the resource-intensive step of re-embedding the page's content and updating the vector database.
- AI responses are rendered as rich text.
- The application uses an open-source LLM model so that the user can use the application free of charge.

## Target Users

1. Potential clients who want to learn more about how Loftwork manages projects and what types of projects they have been engaged in. 

2. Creative people who want to know more about Loftwork because they consider applying for job openings at Loftwork.

## Technical Preferences

- Next.js for front-end and back-end
- Tailwind CSS for styling
- Playwright for web scraping both static HTML and JavaScript-injected contents
- LangChain.js for text splitting
- Hugging Face Inference Endpoints for embeddings (BAAI/bge-m3, 1024-dim vectors) and hosting LLM models (openai/gpt-oss-20b via OpenAI-compatible endpoint)
- Supabase pgvector for storing embeddings (including publication dates as metadata)
- GPT-OSS-20B for an open-source LLM model (as the default option)
- Vercel AI SDK for streaming LLM's response
- Playwright for E2E tests and visual regression tests
- Environment variables for setting configuration options (LLM model, frequency of updating the sources of information, etc.)
- Vercel for deployment
- Vercel Cron Job for the periodic updating of information sources

# Platform prompts

| Type | Output |
|---|---|
| BANNER | news type label, title, date/time/place or key result, full text ≤60 words |
| NEWSLETTER | headline, 80–150-word summary, key persons, date/time/place, outcomes, closing |
| FACEBOOK | opening line, 100–250-word caption, 5W1H summary, outcomes, ideology link, hashtags |
| LINE | title, 40–100-word message, essentials, date/time/place, links/contacts **only if present in NEWS_DATA** |
| WEBSITE | headline, key message, 300–600-word article, image captions, keywords |
| TIKTOK | 3 hooks, caption, hashtags, recommended length, scenes (visual / text overlay / duration), voice-over |
| SHOT_LIST | shots (shot / description / priority) adapted to the real activity, notes |

All use CONTEXT (Key Message + headline) for consistency. Word counts are guidance to the model; the server does not
count Thai words (no reliable word boundaries) — reviewers check length.

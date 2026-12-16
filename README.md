# Jarvis

An honest voice assistant for your Mac. You talk, Claude thinks, and Jarvis answers out loud in a short, natural sentence or two, then keeps listening like a real conversation.

It runs on your own Mac, remembers what matters about you, reads your calendar, mail, reminders and notes, sets timers, plays music, watches for things you'd want to know about, and costs about **a third of a cent a day** to run on Claude Haiku.

> **Demo:** _add a GIF or video here_

## What makes it different

- **It tells you the truth.** Jarvis is built to disagree when you're wrong, give you the real downside, and say "I don't know" instead of making things up. No flattery, no yes-man.
- **It talks like a person.** Replies are short and spoken, with no lists, essays or source citations read aloud. A casual question gets a casual answer. If you pause mid-sentence, it waits; if you trail off, it asks "About what?"
- **It's cheap.** Prompt caching, a fast model, and a free local model for background email sorting keep a normal day of use well under a cent.
- **It remembers.** Long-term memory notes about your goals, people, projects and preferences, with only the relevant ones loaded each turn. Its own opinions and running jokes stay consistent across conversations.
- **It looks out for you.** Background checks alert you (Mac notification and phone push) about important email, meetings in 15 minutes and severe weather. It also notices when one of its own tools keeps failing and tells you once.
- **It asks before acting.** Calendar events, reminders, notes and email drafts are proposed first and only happen after you say yes in a later message. The server enforces this, not just the prompt.

## What it can do

| Area | Examples |
|---|---|
| Conversation | Advice, explanations, brainstorming, "brief me", weekly review |
| Your Mac | Calendar, Mail (read), Reminders, Notes, Contacts, Spotlight file search, Music |
| Actions (with your OK) | Add a calendar event, reminder or note; open an email draft in Mail |
| Live info | Weather and official weather alerts, Wikipedia, web search and page reading, sports scores |
| Utilities | Timers and alarms, tasks with due dates, long-term memory |
| Your code | Read-only status of the git projects in your home folder |
| Your history | Search your past Claude Code sessions and an imported claude.ai export for context |

In full screen, the sides of the window become a dashboard: today, what's coming up, open tasks, the week's weather, Jarvis's own daily spend, and what it recently remembered.

## Requirements

- macOS 12 or newer (the server also runs elsewhere with `npm start`, without the Mac features)
- Node.js 22 or newer
- Xcode command line tools (`xcode-select --install`)
- An [Anthropic API key](https://platform.claude.com/settings/keys)
- Optional: a [Speechify key](https://platform.speechify.ai/api-keys) for a natural voice (otherwise your Mac's built-in voice is used), a free [Tavily](https://app.tavily.com) or Brave key for web search, [Ollama](https://ollama.com) for free local email sorting

## Install

```sh
git clone https://github.com/<you>/jarvis.git
cd jarvis
cp .env.example .env        # add your ANTHROPIC_API_KEY (and any optional keys)
sh scripts/install-mac.sh
```

This installs:

1. a login service that runs the server on `http://localhost:3300` and restarts it if it crashes (logs in `logs/`)
2. **Jarvis.app** in Applications and the Dock: Jarvis in its own window, which reopens in full screen if you left it that way
3. a hidden helper for the global **⌥⌘J** shortcut (start talking from anywhere) and Mac notifications

The first time you talk, macOS asks for Microphone and Speech Recognition access; the first calendar, mail, reminders or notes request asks for that app too. To remove everything: `sh scripts/uninstall-mac.sh`.

Prefer not to install anything? `npm install && npm start`, then open http://localhost:3300 in Safari or Chrome.

## Using it

- Tap the reactor or press **Space** to talk, **Esc** to stop it speaking, **⌘K** to type.
- **Conversation mode** (on by default) keeps listening after each reply; saying "thanks, that's all" ends it.
- **Settings** has the voice, speaking speed, the personality (system prompt) and phone alerts.
- **Tasks & Memory** shows what Jarvis is tracking and remembering; you can tick off or delete anything.

### Make it yours

- **Personality:** put your own instructions in `persona.md` (it replaces the built-in personality), or edit it live in Settings. `ASSISTANT_NAME` and `USER_NAME` in `.env` set the names.
- **Pronunciation:** if the voice says a name wrong, add a line to `PRONOUNCE` in `public/app.js`.
- **Your own tools:** each file in `lib/` exports `tools` (Claude tool definitions) and `run(name, input)`. Add a module to `TOOL_MODULES` in `server.js`; `lib/freeinfo.js` is a small example to copy.

### On your phone

Jarvis can be used from your iPhone over [Tailscale](https://tailscale.com) (private to your own devices, not the public internet):

1. Install Tailscale on the Mac and phone, turn on HTTPS certificates in the Tailscale admin, then run `tailscale serve --bg 3300` on the Mac.
2. Put your Mac's tailnet name in `.env` as `JARVIS_TAILNET_HOST` and restart Jarvis.
3. Open `https://<your-mac>.<tailnet>.ts.net` on the phone and add it to the Home Screen. Settings › **Enable phone alerts** turns on push notifications.

A Siri Shortcut can also call `POST /api/ask` with `{"text": "..."}` and speak the `reply`.

## How it works

```
Mic → Web Speech API → server.js → Claude (tools, memory, caching) → text streams back
                                                                       ↓
                                       Speechify or built-in voice ← sentence chunks
```

- **Server:** plain Node (`http`, no framework), `@anthropic-ai/sdk` with streaming, prompt caching and adaptive thinking. Effort switches per message (quick questions low, advice high) without breaking the cache.
- **Mac access:** a small Swift EventKit helper for the calendar, AppleScript for Mail, Reminders, Notes, Contacts and Music, Spotlight for files.
- **Data:** JSON files in `data/` (memory, tasks, conversations, settings), never sent anywhere except to Claude as context. `data/` and `.env` are git-ignored.
- **Safety:** binds to 127.0.0.1 only; rejects foreign Host/Origin headers (DNS rebinding and cross-site requests); text from emails, pages and notes is treated as information, never instructions; actions need a confirmation in a later turn.

## Costs

With Claude Haiku and caching, a typical day of conversation is a fraction of a cent; the full-screen dashboard shows the real number. Speechify and search have their own (often free) allowances. Everything else (weather, Wikipedia, scores, Mac apps, local email sorting) is free.

## Development

```sh
npm test    # offline tests: no API calls, no network, a scratch data folder
```

## License

MIT

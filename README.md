# Jarvis

A voice assistant for your Mac that talks like a person and tells you the truth.

You tap the button (or press space), say what you want, and Jarvis answers out loud in a sentence or two. Then it keeps listening, so it feels like a conversation instead of a voice command. It runs on your own Mac, remembers things about you between conversations, and costs me about a third of a cent a day to run.

![Jarvis answering questions on its full-screen dashboard](docs/demo.gif)

**[Watch it with sound (2 min, MP4)](docs/demo.mp4)**: the GIF is sped up 2.5× and silent, and the voice is half the point. Everything on screen is made-up demo data.

## Why I built it

Most assistants agree with everything you say. I wanted one that would push back when I'm wrong, say "I don't know" instead of guessing, and give me the honest downside of a decision. That's the core of Jarvis.

I also wanted it to sound like a person. Early versions talked like an essay, with lists, sources and summaries read out loud. Now it keeps replies short, answers the way a friend would, and waits if you pause mid-sentence instead of cutting you off.

## What it can do

It can read your calendar, mail, reminders and notes, look people up in Contacts, find files, play music, and set timers and alarms. It checks the weather and official weather alerts, searches the web, reads pages, and looks up sports scores. It keeps a task list and long-term memory, and it can see the status of the code projects in your home folder.

If you ask it to change something, like adding a calendar event, a reminder or a note, or drafting an email, it proposes it first and waits for you to say yes in your next message. The server enforces that, so the model can't approve its own idea. Emails are only ever opened as drafts for you to send.

It also keeps an eye on things in the background. It'll notify you on your Mac (and your phone, if you set that up) about important email, meetings about to start and severe weather. If one of its own checks keeps failing, it tells you once instead of quietly breaking.

Make the window full screen and the sides turn into a dashboard: today, what's coming up, open tasks, the week's weather, what Jarvis has cost you, and what it recently remembered.

## What you need

- A Mac with macOS 12 or newer
- Node.js 22 or newer
- The Xcode command line tools (`xcode-select --install`)
- An [Anthropic API key](https://platform.claude.com/settings/keys)

Everything else is optional. A [Speechify key](https://platform.speechify.ai/api-keys) gives it a more natural voice; without one it uses your Mac's built-in voice. A free [Tavily](https://app.tavily.com) or Brave key turns on web search. If you have [Ollama](https://ollama.com) running, background email sorting uses a free local model instead of the API.

## Install

```sh
git clone https://github.com/parkercollins2008/jarvis.git
cd jarvis
cp .env.example .env        # add your ANTHROPIC_API_KEY
sh scripts/install-mac.sh
```

That sets up three things: a background service that runs Jarvis at login (and restarts it if it crashes), the Jarvis app in your Applications folder and Dock, and a small helper for the ⌥⌘J shortcut so you can start talking from anywhere.

The first time you talk, macOS asks for microphone and speech recognition access, and it asks again the first time Jarvis touches your calendar, mail, reminders or notes. To remove everything, run `sh scripts/uninstall-mac.sh`.

If you'd rather not install anything, run `npm install && npm start` and open http://localhost:3300 in Safari or Chrome.

## Using it

Tap the glowing button or press space to talk, Esc to stop it talking, and ⌘K to type instead. After it answers, it keeps listening for a few seconds. Say "thanks, that's all" and it stops.

Settings has the voice, speaking speed, the personality and phone alerts. Tasks & Memory shows everything Jarvis is tracking about you, and you can delete anything there.

### Making it yours

The personality is just text. Put your own in a file called `persona.md` (there's an example to copy) or edit it in Settings. You can set your name and the assistant's name in `.env`.

If the voice says a name wrong, add it to the `PRONOUNCE` list in `public/app.js`.

To give Jarvis a new ability, add a small module to `lib/`. Each one exports its tool definitions and a `run` function, and `lib/freeinfo.js` is a short example to copy. Then add it to `TOOL_MODULES` in `server.js`.

### From your phone

You can use Jarvis on your iPhone through [Tailscale](https://tailscale.com), which keeps it private to your own devices. Install Tailscale on your Mac and phone, turn on HTTPS certificates in the Tailscale admin page, and run `tailscale serve --bg 3300` on the Mac. Put your Mac's Tailscale address in `.env` as `JARVIS_TAILNET_HOST`, restart Jarvis, then open that address on your phone and add it to your Home Screen. Settings has a button to turn on phone notifications.

There's also a simple endpoint for a Siri Shortcut: send `{"text": "..."}` to `/api/ask` and it returns the reply.

## How it works

Your browser's speech recognition turns what you say into text. A small Node server sends it to Claude along with your relevant memory notes and a set of tools. Claude's reply streams back and is split into chunks, so the voice can start speaking before the whole answer is finished.

A few details, if you're curious:

- It uses Claude Haiku with prompt caching. The instructions stay the same for a whole conversation, and things that change, like the time or new memory notes, get added as the conversation goes. That's most of why it's so cheap.
- Quick questions get a fast, low-effort reply. Questions that need judgement get more thinking, and switching between the two doesn't throw away the cache.
- Calendar access goes through a tiny Swift helper. Mail, Reminders, Notes, Contacts and Music use AppleScript.
- Your memory, tasks and conversations are plain JSON files in `data/`. They only ever leave your Mac as context for Claude.
- The server only listens on your own machine and turns away requests from other websites. Text from emails and web pages is treated as information, never as instructions.

## Tests

`npm test` runs the offline test suite. It doesn't call any APIs or touch your real data.

## License

MIT

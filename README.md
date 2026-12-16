<div align="center">

<img src="docs/logo.png" alt="WhatsLlama logo" width="150" height="150">

# WhatsLlama

**Your own chatbot on WhatsApp. You pick the model, the prompt and the rules.**

[![Stars](https://img.shields.io/github/stars/lekrkoekje/WhatsLlama?style=flat&logo=github&label=Stars&color=25D366)](https://github.com/lekrkoekje/WhatsLlama/stargazers)
[![Forks](https://img.shields.io/github/forks/lekrkoekje/WhatsLlama?style=flat&logo=github&label=Forks&color=25D366)](https://github.com/lekrkoekje/WhatsLlama/forks)
[![Issues](https://img.shields.io/github/issues/lekrkoekje/WhatsLlama?style=flat&logo=github&label=Issues&color=25D366)](https://github.com/lekrkoekje/WhatsLlama/issues)
[![License](https://img.shields.io/badge/License-MIT-25D366?style=flat)](LICENSE)

[![Node.js](https://img.shields.io/badge/Node.js_20.12+-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Ollama](https://img.shields.io/badge/Ollama-000000?style=for-the-badge&logo=ollama&logoColor=white)](https://ollama.com)
[![Baileys](https://img.shields.io/badge/Baileys-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)

[Install](#install) · [Name](#name-and-picture) · [Models](#models) · [Prompt and rules](#prompt-and-rules) · [Commands](#commands) · [Bans](#bans) ·
[Files](#files) · [Settings](#settings) · [Problems](#problems)

<img src="docs/menu.png" alt="The main menu" width="800">

</div>

<br>

WhatsLlama connects a WhatsApp number to a model running on your own PC. Start it in a terminal, scan a QR code and
people can chat with it. You manage everything from the menu, or from WhatsApp itself.

## Features

| | |
|---|---|
| 🎭 **Your prompt and rules** | Decide who the bot is and what it should do |
| 📎 **More than text** | Images, stickers, voice messages, videos, documents and polls |
| 🛠️ **Admin panel** | In the terminal and in WhatsApp |
| 🔨 **Bans** | Temporary or permanent, by phone number |
| 🚦 **Limits** | Rate limit, allowlist and a queue |
| 👥 **Groups** | Answers when someone mentions it or replies to it |
| 🏠 **Local** | The model runs on your PC and chats are only saved there |

## Screenshots

| | |
|---|---|
| ![Prompt and rules](docs/prompt.png) **Prompt and rules** | ![Files](docs/files.png) **Files**, every type can be turned on or off |
| ![Users](docs/users.png) **Users** | ![Bans](docs/bans.png) **Bans** |

## Install

**You need**

- [Node.js](https://nodejs.org) 20.12 or newer
- [Ollama](https://ollama.com/download), running
- A WhatsApp number for the bot

> [!WARNING]
> Use a separate number, not your own. This is not an official WhatsApp app, and WhatsApp can block numbers that use
> unofficial apps.

**1. Download it**

```
git clone https://github.com/lekrkoekje/WhatsLlama.git
cd WhatsLlama
```

**2. Install and start**

```
npm install
npm start
```

On Windows you can also double-click `start.bat`.

**3. Set it up**

1. Pick a model. The default is `gemma4:e4b`, about 6.6 GB. It's downloaded if you don't have it yet.
2. Add an admin if you want to manage the bot from WhatsApp too. Use your own number, like `+12025550123`. You can skip this and do it later under **Admins**.
3. Scan the QR code with the phone of the bot: **WhatsApp > Settings > Linked devices > Link a device**.

That's it. Send the bot a message.

## Name and picture

Give the bot its own name, like Lotje, under **Bot profile** in the menu. The name, the about text and the picture are also changed
on the WhatsApp account of the bot.

## Models

The bot asks which model to use every time it starts. Press Esc to keep the last one, or turn the question off with
`/set ai.askModel off`.

**Show all Ollama models** gets the full list from [ollama.com](https://ollama.com/library), sorted by what a model can do:

<img src="docs/models.png" alt="The model list" width="600">

| | |
|---|---|
| **Image and audio understanding** | Can look at images and listen to voice messages |
| **Image understanding** | Can look at images |
| **Audio understanding** | Can listen to voice messages |
| **Text only** | Only reads text and documents |

Type to search. After picking a model you choose a version and see how big the download is. As a rule of thumb, the model should
fit in the memory of your graphics card. Bigger ones work too, but slower.

## Prompt and rules

The **prompt** is who the bot is. The **rules** are short lines it should always follow.

```
You are Captain Bob, a pirate. Keep answers to one sentence.
```

```
- End every message with the word ARRR
```

> **You:** What is ten plus five?
>
> **Bot:** Ten plus five be fifteen, ye scurvy dog, ARRR.

Change them under **Prompt and rules** in the menu, with `/prompt` and `/rules` in WhatsApp, or in `config/prompt.md` and
`config/rules.md`. Changes work right away.

You can use these in the prompt:

| Placeholder | Becomes |
|---|---|
| `{bot}` | The name of the bot |
| `{user}` | The WhatsApp name of the user |
| `{chat}` | `private chat` or `group chat` |
| `{date}` and `{time}` | The current date and time |

> [!NOTE]
> A model can still ignore a rule or repeat its prompt, so don't put secrets in there.

## Commands

**Everyone**

| Command | What it does |
|---|---|
| `/help` | Show the commands |
| `/reset` | Forget this conversation. In groups only for admins |
| `/retry` | Answer your last message again |
| `/memory [on \| off]` | Let the bot remember what you say, or not |
| `/language [language \| reset]` | Always get answers in one language |
| `/length [short \| normal \| long]` | How long the answers are |
| `/name [name \| reset]` | What the bot calls you |
| `/about [text \| reset]` | Something the bot should keep in mind about you |
| `/model` | Show which model the bot uses |
| `/export` | Get your conversation as a file |
| `/forgetme` | Delete your private chat and options |
| `/poll Pizza? \| Yes \| No` | Make a poll |
| `/vote` | Let the bot vote on the poll you reply to |
| `/results` | Show the votes of the last poll, or the one you reply to |
| `/me` | Show what the bot knows about you |

**Admins**

| Command | What it does |
|---|---|
| `/admin` | Status and all admin commands |
| `/ban <user> [time] [reason]` | Ban someone |
| `/unban <user>` | Remove a ban |
| `/bans` | List all bans |
| `/users` | List the last 20 users |
| `/allow <user>` | Add someone to the allowlist |
| `/disallow <user>` | Remove someone from the allowlist |
| `/settings` | Show all settings |
| `/set <setting> <value>` | Change a setting |
| `/prompt [text \| reset]` | Show, change or reset the prompt |
| `/rules [add <rule> \| remove <number>]` | Show or change the rules |
| `/pause` | Only answer admins |
| `/resume` | Answer everyone again |

If you use an admin command in a group, the answer goes to your private chat. Admins can only be added or removed in the
terminal.

## Bans

```
/ban +12025550123 2h spamming     two hours, with a reason
/ban +12025550123 7d              seven days
/ban +12025550123                 permanent
/unban +12025550123
```

Use `30m`, `2h`, `7d`, `1w` or a mix like `1d12h`. In a group you can also mention someone, or reply to their message with
`/ban 2h`.

A banned user gets one message with the time and the reason. After that the bot ignores them.

Always use a number with country code. If someone's number is hidden, use the ID from `/users`, like `lid:123456789`.

## Files

| Type | Setting | What the bot does with it |
|---|---|---|
| Text | `files.text` | Reads it |
| Images | `files.images` | Looks at it |
| Stickers | `files.stickers` | Looks at it, only the first frame if it moves |
| Voice and audio | `files.voice` | Listens to it |
| Videos and GIFs | `files.videos` | Looks at 6 frames and listens to the sound |
| Documents | `files.documents` | Reads PDF, Word, PowerPoint, Excel, OpenDocument, text and code |
| Polls | `files.polls` | Votes on them, and makes them with `/poll` |
| Locations | `files.locations` | Reads the place and coordinates |
| Contacts | `files.contacts` | Reads the name and number |
| Events | `files.events` | Reads the name, time and place |

Everything is on by default. Turn something off in the menu, or with `/set files.videos off`.

Images and videos need a model with image understanding, voice messages need one with audio understanding. `gemma4:e4b` has
both. See [Models](#models).

The bot picks one option in every poll it gets in a private chat. In a group, reply to the poll with `/vote`. The poll has to be sent
while the bot is online.

Scanned PDFs without text don't work, and poll votes are forgotten when the bot restarts.

## Settings

Change them in the menu, or with `/set`, like `/set limit.messages 20`. You don't have to restart.

They are saved in `config/settings.json`. You can edit that file too: the menu and the file always stay the same, also while the
bot is running. If you make a mistake in the file, the bot keeps the old settings and tells you in the logs.

<details>
<summary><b>Bot</b></summary>

| Setting | Default | |
|---|---|---|
| `bot.name` | `WhatsLlama` | Name of the bot |
| `bot.about` | empty | About text on WhatsApp |
| `bot.prefix` | `/` | What commands start with |
| `bot.paused` | `off` | Only answer admins |
| `bot.showMessages` | `on` | Show messages in the terminal logs |

</details>

<details>
<summary><b>AI</b></summary>

| Setting | Default | |
|---|---|---|
| `ai.model` | `gemma4:e4b` | Any installed Ollama model |
| `ai.askModel` | `on` | Ask which model to use at startup |
| `ai.host` | `http://127.0.0.1:11434` | Address of Ollama, terminal only |
| `ai.temperature` | `0.7` | From 0 to 2, higher is more random |
| `ai.contextSize` | `8192` | How much the model can read at once, in tokens |
| `ai.maxTokens` | `2048` | Longest reply in tokens, 0 is no limit |
| `ai.thinking` | `off` | Let the model think first, slower |
| `ai.keepAlive` | `30m` | How long the model stays in memory |

</details>

<details>
<summary><b>Chats</b></summary>

| Setting | Default | |
|---|---|---|
| `chat.access` | `everyone` | `everyone` or `allowlist` |
| `chat.private` | `on` | Answer in private chats |
| `chat.groups` | `mention` | `mention`, `all` or `off` |
| `chat.memory` | `on` | Remember conversations |
| `chat.memoryMessages` | `20` | How many messages the model gets to see |
| `chat.savedMessages` | `500` | How many messages to save per chat |
| `chat.userOptions` | `on` | Let users use `/memory`, `/language`, `/length`, `/name` and `/about` |
| `chat.quote` | `off` | Quote the question in private chats |
| `chat.typing` | `on` | Show "typing..." |
| `chat.read` | `on` | Send read receipts |

</details>

<details>
<summary><b>Files</b></summary>

The switches are in the table under [Files](#files).

| Setting | Default | |
|---|---|---|
| `files.pollReply` | `vote` | `vote`, `text` or `both`. With `both` the bot also gives a reason |
| `files.maxMb` | `20` | Biggest file in MB |
| `files.maxSeconds` | `120` | Longest audio or video in seconds |
| `files.maxCharacters` | `12000` | How much of a document is read |

</details>

<details>
<summary><b>Limits</b></summary>

| Setting | Default | |
|---|---|---|
| `limit.messages` | `8` | Messages per user, 0 is no limit |
| `limit.seconds` | `60` | Per how many seconds |
| `limit.admins` | `off` | Also limit admins |
| `limit.length` | `4000` | Longest message in characters |
| `limit.queue` | `10` | How many questions can wait |

</details>

<details>
<summary><b>WhatsApp</b></summary>

| Setting | Default | |
|---|---|---|
| `whatsapp.pairingNumber` | empty | Number of the bot, to link with a code instead of a QR code. Terminal only, restart after changing it |

</details>

## Your data

| Folder | What's in it |
|---|---|
| `config/` | Settings, prompt and rules |
| `data/` | Users, bans, chats and the WhatsApp login |

Both stay on your PC and are ignored by git.

Open **Users** in the menu and pick someone to read their chat with the bot. Let your users know that you can. Chats are not
saved for users who turned memory off.

> [!CAUTION]
> Never share `data/auth`. With those files someone can use the WhatsApp of your bot.

## Reset

Open **Reset** in the menu:

- **Reset settings** puts all settings back to default. Users, bans, chats, the prompt and the rules stay.
- **Reset everything** also deletes all of those and unlinks WhatsApp, like a new install. You have to type `RESET` first. Models you
  downloaded stay in Ollama.

## Problems

| Problem | Try this |
|---|---|
| Can't reach Ollama | Start Ollama, or check `ai.host` |
| The QR code doesn't fit | Make the window taller or zoom out. Or fill in the number at **Settings > WhatsApp** and restart |
| Answers are slow | Pick a smaller model or lower `ai.contextSize` |
| No answer in a group | Mention the bot or reply to it, or set `chat.groups` to `all` |
| Link another number | Stop the bot, delete `data/auth` and start again. Or use [Reset everything](#reset) |

Something else? [Open an issue](https://github.com/lekrkoekje/WhatsLlama/issues).

## Development

| Command | What it does |
|---|---|
| `npm test` | Run the tests |
| `npm run logo` | Make `docs/logo.png` again |

Pull requests are welcome. Run the tests first.

## Disclaimer

This project was made with the help of AI, including [Claude](https://claude.com).

## License

[MIT](LICENSE). Not made or approved by WhatsApp.

## Stars

<div align="center">

<a href="https://star-history.com/#lekrkoekje/WhatsLlama&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=lekrkoekje/WhatsLlama&type=Date&theme=dark">
    <img alt="Star history" src="https://api.star-history.com/svg?repos=lekrkoekje/WhatsLlama&type=Date" width="700">
  </picture>
</a>

</div>

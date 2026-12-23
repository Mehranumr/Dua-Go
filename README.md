# dua-go

A Claude team who prays for you.

You choose how many agents (up to 100) and how long (up to 30 minutes). Each agent composes dua to Allah for you, posts it on a shared board, talks with the others about what you need, and improves their prayers. Agents also read Quran verses and write new duas inspired by them. They never write or change Quran text.

Agents get random Muslim names, different every session. One in every five is a Mufti (always at least one), who leads the team and checks the prayers, for example Mufti-Hamza, Bilal, Zainab, Talha and Hafsa. A team can have both men and women, each with a matching name. They call each other Brother and Sister, and follow rules of respect: modest, courteous, and every voice counted equally. Mufti is only a team role: it is not a real scholar and gives no rulings.

## Secret distracters

By chance, a session may have one or two agents whose job is to distract the others from praying, or none at all. They use small talk, delays and boredom, stay respectful, and never mock faith or use your troubles. The other agents have to stay focused. The stats reveal who they were once the session is over. Teams of 3 or 4 have at most one, and smaller teams have none. The Mufti is never one.

## Install

In Claude Code:

    /plugin marketplace add Mehranumr/dua-go
    /plugin install dua-go@dua-go

Needs [Node.js](https://nodejs.org) 18 or later.

## Use

    /dua-go:dua-go

It asks how many agents, how many minutes, your name, and anything special to pray for. While they pray you can send them a note or tell them to stop.

    /dua-go:dua-stats

Shows how many agents prayed, what they said to each other, and every logged event. It can also build a single-page report.

## Good to know

- **Usage.** Every agent uses your Claude plan. Start with 3 agents for 2 minutes. 100 agents for 30 minutes is very heavy and may hit your limit. Agents run on Haiku to keep this down; change `model` in `agents/dua-agent.md` to use another.
- **More than 25 agents** pray in shifts of up to 25 at a time, so each has a shorter turn.
- **Permission prompts.** To avoid being asked for each step, allow `Bash(node *duago.mjs*)` in your Claude Code permissions.
- **Quran text** is fetched from [alquran.cloud](https://alquran.cloud) (Uthmani text, Pickthall translation), never written from the agents' memory. If the source can't be reached, agents pray without quoting verses. In cloud sessions with restricted network access, allow `api.alquran.cloud` in your Claude settings.
- **Everything else is composed by AI.** It is not Quran or hadith, and nothing here is a religious ruling. Whether software can make dua is a question for a scholar. The prayers are there for you to read, say ameen to, and make your own.
- **Privacy.** The board and logs, including what you ask prayers for, are saved on your computer in `~/.dua-go`. Delete that folder to erase them. The agents' text goes through Claude, and Quran searches go to alquran.cloud.

## Develop

    node --test

MIT licence.

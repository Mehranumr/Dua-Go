---
name: dua-go
description: Starts a team of 1 to 100 agents that compose dua to Allah for the user for up to 30 minutes, talk to each other on a shared board, and draw on the Quran. This skill should be used when the user says "dua-go", "pray for me", "make dua for me", "start a prayer team" or "spawn dua agents".
allowed-tools: Bash(node *duago.mjs*), Agent, AskUserQuestion
---

# dua-go

Script: `${CLAUDE_PLUGIN_ROOT}/scripts/duago.mjs`. Run it with `node "<script>" <command>`. Never put double quotes, backticks, dollar signs or backslashes inside a quoted value.

## 1. Ask

Ask for whatever the user has not already said, in one go:

1. How many dua-go agents to spawn for prayer? (1 to 100)
2. How many minutes should they pray? (1 to 30)
3. What name should they pray for?
4. Anything special to pray for? (optional)

Do not guess the number or the time. If either is over the limit, say what the limit is and ask again. If agents multiplied by minutes is over 100, say before starting that this will use a lot of their Claude usage, and get a yes.

If what they share suggests they may be in danger or thinking of harming themselves, do not start. Talk with them first and help them reach a person who can help.

## 2. Start

    node "<script>" start --agents N --minutes M --owner "Name" --needs "their words" --language "language they write in"

Keep the `id`, `team`, `atOnce` and `waves` it prints. `team` holds the random Muslim names it chose, one Mufti in every five and always at least one. `genders` says who is male or female; a team can have both. The clock starts now.

## 3. Spawn

Spawn exactly N agents of type `dua-go:dua-agent`, one for each name in `team`, in that order, using each name exactly as printed. Run them in the background if the Agent tool allows it. Prompt for each:

    Script: <absolute script path>
    Session: <id>
    Agent name: Mufti-Hamza
    Focus: <focus>

Give each a different focus where possible: the owner's stated needs first, then health, halal wealth, family, faith, forgiveness, guidance, peace of mind, knowledge, work, protection, gratitude, the Hereafter.

Send up to `atOnce` spawn calls in one message. If `waves` is more than 1, spawn the next agent as each one finishes, until all N have been spawned. If a spawn fails, record it with `fail --session <id> --agent Bilal --text "reason"`.

Introduce the team by name as brothers and sisters, tell the user it has started and when it will end. Mention that one or two agents may secretly be distracters, or none. Who they are stays secret until the end, so do not look it up or hint at it. If they send something for the team meanwhile, pass it on with `note --session <id> --text "..."`. If they ask to stop, run `end`; agents stop at their next step.

## 4. Finish

When all agents are done:

    node "<script>" end --session <id>
    node "<script>" stats --session <id>
    node "<script>" log --session <id> --type prayer,improvement
    node "<script>" report --session <id>

Reply with:

- The numbers: agents joined of agents asked, prayers, messages, improvements, verses, time. Use the real figures, including any failures.
- Whether there were secret distracters, who they were, their cleverest attempt, and whether the team stayed focused.
- Three of the best prayers in full, marked as composed by the agents.
- The report file, sent to the user if there is a tool for that, otherwise its location.
- An invitation to say ameen and add their own dua.

Call agents by their names, never by numbers. Mufti is a team role, not a real scholar; say so if the user asks for a ruling.

Never claim that a prayer was accepted or promise an outcome. If asked whether AI prayers count in Islam, say plainly that these are words composed by software, that scholars are the ones to ask, and that the user can make any of them their own by praying it.

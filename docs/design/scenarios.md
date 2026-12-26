# Scenarios

Six everyday scenarios walked through the [domain model](domain.md). Questions they raised are settled and listed in
the domain model's settled details. Decided (2026-12-21).

## Who owns what

- **A Bot owns who does it**: its role, domain, capabilities and its own memory (role experience, such as how you
  reply to mail). A Bot owns no particular matter.
- **Capabilities own what can be touched**: connectors, skills and tools installed in dsh. A Bot's preset brings its
  own; a space can add the MCP servers and skills its matter needs, or narrow them. Accounts and data stay in the
  outside service. Writes such as sending, posting and paying always become decisions.
- **A space owns which matter**: instructions, members, the lead Bot, the task board, connected GitHub repositories
  (main and extra folders), the space's own skills and MCP servers, schedules, space notes, and the report level.
- **The default Space owns you**: everyday requests that belong to no matter, and summaries across matters, handled by
  the SuperAgent.

## Where schedules go

Schedules belong to spaces, and each space's lead runs its own: the SuperAgent in the default Space, the lead Bot in
every other. The result arrives as a message in that space. The SuperAgent represents you in every space, sees those
messages, and brings what matters to your default Space at the space's report level; what needs you, the lead Bot raises
as a decision. Bots never message the SuperAgent privately.

A Bot can be in several spaces, so a schedule on a Bot couldn't say where its result goes or whose context it uses; on a
space, the result has a fixed home and the history is in the space. Upstream schedules can target only root sessions,
not subagents, which agrees.

## 1. Mail

- **Bots and capabilities**: the built-in Mail Bot with a mailbox connector (read, sort, draft); sending is a
  decision. Its memory holds who matters and how you reply. Upstream connectors have no Gmail yet, so existing ones
  come first.
- **Space**: everyday mail needs no space; handling mail isn't one matter. When mail turns into an ongoing matter
  (back and forth over renovation quotes), the SuperAgent opens a renovation space with the Mail Bot as a member.
- **Schedule**: on the default Space. Every morning at 8 the SuperAgent has the Mail Bot sort mail and gives you a
  summary, with drafts for what needs a reply, as decisions. Or event-triggered: sort when new mail arrives.

## 2. Several GitHub projects

- **Bots and capabilities**: a Developer Bot (custom, copied from the General Bot) with a GitHub connector and tools to
  write code and run commands; a Reviewer Bot; a Writer Bot for docs. The Developer Bot's memory holds your coding
  habits across projects.
- **Space**: one space per project, led by the Developer Bot. Its main folder is the local repository, with extra
  folders as needed; instructions name the repository and its conventions; space notes track progress and decisions.
- **Schedule**: every morning each project's space reports pull requests, CI and issues. Its report level is "things
  for you to see", so the SuperAgent says only "Project A has two pull requests for you to review". Merging is a
  decision.
- **Across**: when two projects share a library, @-mention space B from space A.

## 3. Personal health

- **Bots and capabilities**: a custom Health Bot, starting from manual records and reading photos, later a health data
  connector; a Diet Bot. Booking a doctor needs your approval.
- **Space**: a health space led by the Health Bot; its notes hold your goals, such as sleep and weight.
- **Schedule**: a reminder to log every evening at 9 and a weekly report on Sunday. Report level: the weekly report
  only.
- **Privacy**: health details stay with the Health Bot and this space; the SuperAgent's memory doesn't copy them; the
  default Space only says "This week's health report is ready".

## 4. A personal social media account

- **Bots and capabilities**: an Operator Bot leads, a Researcher Bot finds topics, a Writer Bot drafts and learns your
  voice. Capabilities: web search and the network's connector, which upstream doesn't have yet.
- **Space**: its instructions set the positioning, topics to avoid and posting frequency.
- **Schedule**: at 9 every day the Researcher posts topics in the space, the Operator picks and assigns them to the
  Writer, and each draft becomes the Operator's decision before it posts; numbers are summed up weekly. You can
  @-mention the Writer in the space to revise.

## 5. Planning a trip (a matter with an end)

- **Space**: a Japan trip space led by an Itinerary Bot, with Researcher and Calendar as members; archived on return.
- **Decisions**: booking hotels and flights costs money and is a decision; the Calendar Bot asks through the lead Bot
  before adding the itinerary to your calendar.
- **Schedule**: daily flight checks in the week before departure; changes are posted in the space and brought to your
  default Space.

## 6. Talking to one Bot (practising English)

- **Space**: a space with only you and an English Teacher Bot, which leads it; no new object.
- **Schedule**: a small exercise in the space every evening.

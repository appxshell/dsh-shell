# DSH Shell design

DSH Shell is a personal agent for everyday people, not an engineering client for dsh. You talk to your SuperAgent by
default; it takes the request and answers itself, hands it to a Bot, or opens a Space, where a lead Bot runs member
Bots and you can step in and @-mention any of them. Its shape follows mature personal agents; underneath it is
DeepSeek Harness, assembled from its official, pluggable capabilities, with the interface redesigned rather than the
official client copied. dsh is still in developer preview, and its versions break each other.

Terms are in [GLOSSARY.md](../GLOSSARY.md); how the code is organised is in [ARCHITECTURE.md](../ARCHITECTURE.md);
the reasons for hard-to-undo choices are in [decisions/](../decisions/).

## Key points

- **Two lanes.** Between people and agents (talking in spaces, decisions, deliverables) and between agents (handing out
  work, task boards) are designed apart.
- **SuperAgent.** Your default contact and representative, and the lead of your default Space; it remembers you and
  coordinates across spaces.
- **Bot.** An upstream agent preset underneath, a Bot in the app. Its preset brings its capabilities; a space can add
  MCP servers and skills and narrow what it reaches. Each Bot keeps its own memory of the role.
- **Space.** The only kind of place there is. Your default Space is where you talk with the SuperAgent, which leads it;
  it is there from the start and can't be deleted. Every other is a Team-mode root session run by a lead Bot (the
  General Bot when none is chosen), with instructions, connected GitHub repositories as folders, schedules, skills and
  MCP servers. Spaces talk by message or @-mention.
- **Decisions.** Raised only by the SuperAgent or a lead Bot; they never expire, are withdrawn when their task ends,
  and notify once.
- **Deliverables.** On a level with decisions: documents, pages, sheets and images made with the agents, handed over
  by the SuperAgent or a lead Bot, versioned by the plugin, and opened on any device.
- **A2A.** Each Bot, each space and the SuperAgent has an Agent Card; work between cards uses A2A's tasks, messages,
  artifacts and states, and inside a card stays upstream Team. The DSH protocol follows A2A's structure.
- **Host.** One Rust library, in the desktop app and in `dsh-shell` for headless Linux and Docker. It runs no agents and stores no business
  data; the plugin implements the protocol, and the host signs in, relays, resumes, sends files and pushes.
- **link.** Only the channel between the host and the apps; dsh never touches it. Phone notifications belong to
  DSH and ship in the first release.
- **M0.** On the desktop, walk once through person → SuperAgent → Bot and once through a space led by a lead Bot;
  run the same host once on headless Linux.

## How to read these pages

Every page marks what it says:

- **Decided**: agreed with the maintainer; changing it means a new decision.
- **Proposed**: the current best answer, not yet agreed.
- **Unverified**: rests on upstream documentation or on a test without a model; M0 verifies it.

| Page                             | What it settles                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [product.md](product.md)         | Who it is for, what it does and doesn't, how it compares, the six places                                |
| [interaction.md](interaction.md) | Navigation, spaces, tasks, deliverables, Bots, key flows, and every screen                              |
| [domain.md](domain.md)           | The domain objects, how they relate, their lifecycles, Spaces, Agent Cards                              |
| [scenarios.md](scenarios.md)     | Six everyday scenarios walked through the model                                                         |
| [upstream.md](upstream.md)       | What dsh already provides, what we add, what was verified, and the A2A map                              |
| [protocol.md](protocol.md)       | What is still to come in the DSH protocol; what it does now is in [reference](../reference/protocol.md) |
| [plugin.md](plugin.md)           | The dsh plugin: install, modules, data, flows, agent tools, presets, tiers                              |
| [host.md](host.md)               | The host: duties, modules, processes, flows, and what was agreed with link                              |
| [link.md](link.md)               | The boundary with link.xshell                                                                           |
| [plan.md](plan.md)               | M0, notifications right after it, and the risks                                                         |
| [dsh-bot.md](dsh-bot.md)         | What the earlier prototype taught                                                                       |

The two lanes, the SuperAgent, Bots, Spaces, decisions, deliverables, A2A alignment, the five parts, the host in Rust,
the plugin implementing the protocol and the repository layout are decided. Detailed designs of the plugin, host,
protocol and screens are proposed and will be refined when code is written.

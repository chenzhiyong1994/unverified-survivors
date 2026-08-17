<div align="center">

**English** | [简体中文](README.zh-CN.md)

# Unverified Survivors

**生者未明**

Seven life signals. Five access records. Before the lights return, decide who is still human.

An offline-first, single-player social deduction game built with native Canvas for WeChat Mini Game.

[![CI](https://github.com/chenzhiyong1994/unverified-survivors/actions/workflows/test.yml/badge.svg)](https://github.com/chenzhiyong1994/unverified-survivors/actions/workflows/test.yml)
![Version](https://img.shields.io/badge/version-0.4.0-c89b54)
![Platform](https://img.shields.io/badge/platform-WeChat_Mini_Game-07C160)
![Canvas](https://img.shields.io/badge/render-native_Canvas-0c5255)
[![MIT License](https://img.shields.io/badge/license-MIT-e6dfcf)](LICENSE)

</div>

![Unverified Survivors cover: seven survivors wait for identity verification in a rain-soaked underground shelter](.github/assets/hero.png)

A violent storm has sealed the subway—and the E-17 civil-defense shelter with it. You and six strangers are waiting for the exit to unlock, but the access log and the life-sign scanner disagree: there are more signals in the room than there should be.

Unverified Survivors compresses the tension of multiplayer social deduction into a 6–10 minute solo investigation. You have only a few questions, so every claimed role, night action, signal reading, and relationship must be cross-checked. The NPCs form suspicions, alliances, mistakes, and isolation recommendations from their own limited knowledge. The final authorization is yours—and when the evidence is weak, you can choose to wait.

## Gameplay

<p align="center">
  <img src=".github/assets/gameplay-intro.jpg" width="31%" alt="Incident archive and opening setup" />
  <img src=".github/assets/gameplay-inquiry.jpg" width="31%" alt="Structured inquiries and character dossiers" />
  <img src=".github/assets/gameplay-vote.jpg" width="31%" alt="The player makes the final isolation decision after NPC recommendations" />
</p>

<p align="center"><sub>Incident archive · Limited inquiries · Isolation decision (development build)</sub></p>

## What the game is exploring

| Design question | Unverified Survivors' answer |
| --- | --- |
| How can a solo game preserve social deduction? | Every NPC independently tracks suspicion, trust, stress, grudges, and credibility, and can act only on information available from their own point of view. |
| How can lies be deduced instead of generated at random? | Claimed roles, night reports, and named suspects become structured records. A mimic keeps the same cover identity across rounds, giving the player something concrete to verify. |
| How do you stop optional AI from becoming the source of truth? | Identity, action outcomes, testimony facts, survival state, and endings are resolved by a deterministic engine. A model may only rewrite delivery or propose an action that passes validation. |
| How can failure still feel useful? | Isolation and lost life signals reveal identities and resolve the source of earlier testimony. The final debrief exposes every role, interference target, and decisive evidence chain. |

## The match loop

```text
Identity check → Blackout → Secret actions / mimic interference → Emergency lights
      ↑                                                        ↓
   Debrief ← Isolate or wait ← NPC recommendations ← Three inquiries
```

- **Seven players, randomized identities:** two mimics hide among an Inspector, Medic, Night Watcher, Signal Listener, and Survivor. The player may also be a mimic.
- **Limited but comparable information:** inspection targets, adjacent seats, signal counts, protection, and medical actions are stored as structured facts.
- **A true statement may still be unreliable:** a human can be unknowingly affected by mimic interference, corrupting an ability result or causing an action to fail.
- **No real-time speaking pressure:** stop and think at any point; the game is designed as a compact deduction session for one player on a phone.
- **Reproducible edge cases:** all randomness comes from a seeded `Random` instance, so unusual matches can be replayed and debugged.

## Two ways to run the NPCs

The default mode is fully offline. It needs no model, network connection, or API key; the built-in personality and rules systems handle NPC judgments, night actions, and isolation recommendations.

The optional **AI takeover mode** sends each NPC's minimal private context to a self-hosted relay in a separate request. The model can add character voice and choose candidate actions, but the rules engine remains the only authority. It never exposes secrets outside that NPC's point of view, and it rejects any response that changes names, numbers, or mechanical conclusions. Invalid responses fall back locally without blocking the match.

See [AI takeover mode](docs/AI_MODE.md) for the trust boundary, protocol, and deployment details. The design documentation is currently written in Chinese.

## Quick start

### Run in WeChat Developer Tools

1. Install WeChat Developer Tools and import a **Mini Game** project.
2. Select the repository root. The open-source configuration uses `touristappid`, so it can compile in visitor mode.
3. Compile the project and enter the E-17 shelter from the title screen.
4. Music starts after the first user interaction, as required by mobile autoplay restrictions.

The game itself has no build step and no runtime npm dependencies.

### Run the tests

Node.js 20 or newer is required.

```bash
npm test
```

The suite covers identity allocation, limited inquiries, stable cover identities, signal readings, hidden interference, injuries and facility pressure, AI grounding boundaries, and full automated matches across 40 different seeds.

### Exercise the optional AI protocol

Run the local simulator without calling a model:

```bash
npm run mock:ai
```

Connect an OpenAI-compatible external service:

```powershell
Copy-Item .env.example .env.local
# Add a newly created server-side key to .env.local
npm run relay:edgefn
```

Real credentials must remain in server-side environment variables. Production builds must call a self-hosted HTTPS relay; never place a model provider key in the Mini Game package.

## Repository layout

```text
├── audio/                     # Original release music and sound effects
├── docs/                      # Game, NPC, AI, and asset documentation
├── images/                    # Shelter background and character sheets
├── js/
│   ├── ai/                    # Optional AI client and configuration
│   ├── audio/                 # WeChat audio lifecycle
│   ├── game/                  # Content, RNG, NPC decisions, and state machine
│   └── ui/                    # Canvas UI and asset loading
├── scripts/                   # Reproducible audio generation and protocol simulator
├── server/                    # External model relay
└── tests/                     # Engine, AI, relay, and visual test harnesses
```

The authoritative rules live in [`js/game/engine.js`](js/game/engine.js), while offline NPC decisions live in [`js/game/npc-brain.js`](js/game/npc-brain.js). Neither depends on the WeChat API, so both can be verified directly in Node.js.

## Design notes

- [World, identities, and match loop](docs/GAME_DESIGN.md) (Chinese)
- [NPC beliefs, inquiries, and recommendations](docs/NPC_SYSTEM.md) (Chinese)
- [AI trust boundary and relay protocol](docs/AI_MODE.md) (Chinese)
- [Image and procedural audio provenance](docs/ASSETS.md) (Chinese)

## Current status

`0.4.0` is a complete playable development build. It includes the first chapter, **Rainbound Station**, a pool of ten NPC characters, and one seven-player identity setup. Current directions include:

- A smoother onboarding flow and difficulty levels
- New chapters, identity scripts, and cross-checkable information abilities
- Story saves, a character archive, and match history
- Accessibility options and broader on-device performance testing

If you are interested in rules design, narrative systems, Canvas interaction, or testing, start with the [contribution guide](CONTRIBUTING.md) (Chinese). For behavior bugs, a reproducible seed is often more useful than a long description.

## License

Unless a file says otherwise, the code, documentation, and original assets in this repository are available under the [MIT License](LICENSE).

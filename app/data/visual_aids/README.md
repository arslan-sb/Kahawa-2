# Visual Aids (picture guides)

Picture guides sent to farmers **after** the approved answer SMS, only to phones that can show pictures. Screen label:
**"Visual Aid"**. In the demo they arrive on the simulated phone; in a real deployment they would go out by WhatsApp or
a similar channel (to be decided; WhatsApp needs smartphones, opt-in, approved templates and is charged per message).

- `originals/` – the pictures exactly as provided by the team on 2026-10-20 (PNG, 1024 px wide, ~3 MB each).
- `manifest.json` – which problem and approved answer each picture belongs to, its status
  (`ready` / `waiting` / `blocked`), the steps it shows, and the issues found. **The app sends only `ready` pictures
  whose answer is approved.**
- Plan for the feature: [`../../../docs/PLAN-visual-aid.md`](../../../docs/PLAN-visual-aid.md).

Status on 2026-10-20: twig borer and berry borer `ready`; red blister `waiting` (answer is a draft); leaf rust and stem
borers `blocked` (pesticide product names and doses; stem borers is not in the problem list). Coffee wilt and leaf
caterpillars have no picture yet. All pictures: English text only, pending agronomist + native-speaker review.

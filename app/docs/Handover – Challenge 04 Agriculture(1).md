# Handover – Challenge 04 Agriculture & Field Voice

Oct 3, 2026 · @Daniel

## Key facts

Source: the brief “Small AI for Development Hackathon” (Challenge 04, Concept Note). We chose the **Agriculture** track. The Health and Tourism tracks are left out here.

|  |  |
| --- | --- |
| Organisers | World Bank Group (Digital & AI Vice Presidency) with the Youth Summit, DEC, ITS and Hack-Nation; in collaboration with MIT Club of Northern California and MIT Club of Germany |
| Hack-Nation's role | Runs the competition and submits a shortlist of finalists to the Bank |
| Eligibility | Ages 18–35 (UN definition of youth), open to 150+ countries; applicants from emerging economies encouraged |
| Competition | 3–4 October 2026; submit by the end of the weekend |
| Shortlist | 5–6 October 2026, by expert evaluators from health, agriculture and tourism; each sector panel picks its own finalists |
| Winners | One team per sector, three in total |
| Prize | One representative per winning team travels to Seoul (flight and lodging covered; visa details sent directly): Ignite Talk at the Global AI & Digital Summit on 21 October 2026 (summit 19–22 October, co-hosted by the World Bank Group and the Government of Korea), plus networking and, where feasible, introductions to investors, private sector, MSMEs and government officials. Winners travel by 18 October |

## Guiding question and Small AI

**Guiding question:** *What does localizing AI development mean for you?* Teams should reflect on developing AI for their own context, language and local needs, and speak candidly about opportunities **and risks**. Entries that acknowledge these trade-offs are encouraged.

**Background from the brief:** 2.6 billion people are offline (2024). Internet use is over 90% in high-income and 27% in low-income countries. 800 million people lack official ID. 1.2 billion young people in the Global South reach working age, against 420 million projected jobs. Most AI apps assume reliable connectivity, a smartphone and a user who knows how to prompt. This challenge targets settings where these are strained, limited or intermittent.

**Small AI, as defined in the brief:**

- a design approach for **targeted, use-case-driven AI**
- uses AI capabilities (pattern recognition, text generation, understanding context) on **a single, well-defined problem**
- runs on **a device easily accessible to users**: a basic phone, or small hardware such as a sensor or microcontroller running the model locally
- may be predictive, generative or agentic
- **relies little on data-centre infrastructure** and works where **connectivity is weak or absent**
- can be trained or tuned on **local data**
- centres the user through common interfaces such as **SMS and voice**
- is governed by the operating constraint and the problem, not by the model's scale

**Caveat:** A good AI solution is not enough on its own. Small AI depends on enablers: adequate connectivity, digital literacy and trusted local institutions. Without them, even the best tool stays a pilot. The solution must show a **clear and distinct value add**. Teams address **one** sector challenge.

## Persona: Noor

Noor is fictional; her constraints are not. They come from World Bank work on primary health care in the Solomon Islands, farmers' access to digital advisory and markets in Côte d'Ivoire, and tourism and small operators in The Gambia.

|  |  |
| --- | --- |
| Person | 38, smallholder farmer in the Ondera highlands |
| Farm | 2 hectares: coffee on the upper slope, maize and beans below |
| Cooperative | Member of the Ondera Coffee Cooperative for 11 years |
| Family | Daughter (16) boards at school in the district town, home on weekends |
| Language | Local language at home; the national language when needed, e.g. with tourists |
| Own phone | Used for calls, messages and mobile money |
| Smartphone | Her daughter's, used only on weekends with her help, mostly for YouTube news |
| Internet | No Wi-Fi; buys 3G data bundles when needed |
| Daily routine | Out on the slope most of the day; **the phone stays at the house** |

**Her situation in agriculture:** Her coffee yields have slipped and she is not sure why. The extension officer reached her village twice last year. At harvest, a buyer names a price she has no independent reference for.

## Our track: Agriculture (Annex B)

**Scenario:** Noor's coffee yields have dropped this season and she cannot say why. The nearest extension officer visits the sub-county twice a year at best. At harvest she sells her parchment to whichever middleman drives up the valley, at whatever price he names.

**The problem:** Smallholders lack timely, localized advice on what is affecting their crop, and independent information on what it is worth at sale time. Public extension services are constrained by staff shortages, manual data collection and delayed alerts. Often the binding constraint is the absence of a working **farmer registry**, not of an algorithm: without one, no tool, digital or otherwise, can reach farmers at scale.

**Digital tools already in use:** In Côte d'Ivoire the World Bank supports platforms that register producers and deliver advisory, price and input information via web and mobile. The World Bank Group's AgriConnect initiative aims to reach 300 million farmers and double annual agribusiness investment to $9 billion by 2030.

**Where AI can add value:** Wadhwani AI's cotton pest tool in India: a farmer photographs a pheromone trap, the model counts and identifies the pests and advises whether and when to spray, running offline on a basic smartphone. A second promising line is **voice-based advisory in local languages**, where literacy or screen literacy is a constraint.

**Preconditions:** In Ukraine, a working farmer registry unlocked advisory, insurance and grants for 150,000 farmers. AI stacked on absent registries, absent phones or absent trust in the advisory system will be hard to implement.

**Hackathon task:** Design and demonstrate a Small AI solution that helps Noor **make, communicate or act on one better agricultural decision**. Examples from the brief: identifying a crop or post-harvest problem, timing a farming activity, accessing localized advisory, documenting a field observation, improving quality, value addition, or connecting evidence to a pricing, market or extension-service next step.

**Agriculture datasets (suggestions, not required):**

| Dataset | What it is | Note from the brief |
| --- | --- | --- |
| LSMS-ISA (World Bank Microdata Library) | Georeferenced farm household panels, several African countries | Smallholder farmer data |
| Cassava Leaf Disease, iBean (Makerere University) | Crop disease photos taken in real fields by farmers | Closer to the scenario |
| PlantVillage | \~54,000 leaf images, 38 disease classes | Plain-background studio images; be honest about the gap |
| PlantDoc | \~2,600 images from real field conditions | Counterweight to PlantVillage |
| BRACOL | Arabica coffee leaf disease and pest images | Directly relevant to Noor's crop |
| WFP food prices (via HDX) | Market price series for staples | The independent price reference Noor lacks |
| CHIRPS | Gridded historical rainfall | Grounds rainfall claims in real data |
| iSDAsoil, SoilGrids | Soil maps (pH, nutrients, texture); iSDAsoil Africa at 30 m | Plot-level soil context |
| Digital Earth Africa | Analysis-ready Sentinel-2 and Landsat imagery | Cropland condition over time |
| Sentinel-2, Landsat | Global open satellite imagery (Copernicus) | Beyond Africa |
| NASA POWER | Agro-climate data by coordinates, no registration | Timing actions to actual weather |
| FAOSTAT | Production, yield and price statistics | Background numbers |

## What to build, rules and guardrails

Over one weekend, build **one** Small AI tool for **one** sector and show it works within that sector's constraints. Read the annex first: it gives constraints and evidence; the design choices are ours to make and justify.

**By the end of the weekend we need:**

1. **A working prototype:** phone app, chatbot, SMS service, voice line, etc., addressing one or more of Noor's challenges. No-code and vibe-coded builds welcome.
2. **A clear answer on the AI** (machine learning, NLP, computer vision, generative AI, etc.): what is used and how it creates value or better use of technology compared to other digital tools. *If SMS, a spreadsheet or a Google search could do the same job, AI may not be the best tool to invest in.*
3. **Proof it works:** e.g. an image it helps classify, a conversation it helps translate, a set of reviews it helps analyse. Be creative.

**Rules (whatever form the solution takes):**

- it runs on a **device the user already has**
- its **core feature works offline**
- its **model files are small enough** to side-load or send over a weak connection
- **at least one interaction is in a local language**, by voice or text: **name the language**, and expect to be asked how the tool would fare in a less-supported one

**AI guardrails:**

- **Human in the loop:** a person makes the final call. The tool informs a decision and flags what it is unsure of; it does not act on the user's behalf. An agentic workflow must check in with the user appropriately.
- **Avoid hallucinations.**
- **Fail-safe (part of the pass/fail criterion):** when the data is not enough for a definitive answer, the AI signposts to a decision-maker, e.g. *“not sure — ask a person”*, instead of guessing; a human stays in the loop where relevant.

**Useful terms from the glossary:** *Store-and-forward* = save now, send when a signal appears. *Quantization* = shrinking a model to fit a basic device or a weak link. *Fixed list of answers* = everything the tool is allowed to say; if it can say anything, it cannot be checked for safety. *Low-resource language* = little digital text or speech available.

## Data requirements

Every entry must **cite its data sources**. Listed datasets are suggestions; better ones are welcome. **Check the terms yourself** before building, as access conditions change. A strong entry uses **both layers**: common datasets (language, connectivity, evidence) and sector datasets (what the tool works on).

**Two kinds of data:**

1. **Data that shows the problem and the gap:** e.g. officer absence, travel time, the phone-vs-smartphone gap among women. Cite **source, year and country**. Note if the closest figures come from synthetic data modelling an article or journal.
2. **Data you build with:** what the tool learns from (speech recordings, labelled photos, example messages). Name **every dataset, its source, licence and size**. You must also state **what your data does not cover; this is scored**. Synthetic data is allowed if **labelled as synthetic**.

**Common datasets (all sectors):**

| Group | Datasets |
| --- | --- |
| A Language and speech | Mozilla Common Voice (CC0, many African and South Asian languages, accepts contributions) · FLEURS (speech benchmark, \~100 languages) · Meta MMS (speech recognition and synthesis, 1,000+ languages) · FLORES-200 / NLLB-200 (translation, 200 languages) · OPUS (parallel corpora) · MASSIVE (\~1M utterances, 51 languages, labelled by intent) · Masakhane (African-language NLP) · AI4Bharat / IndicVoices |
| B Connectivity, devices, inclusion | GSMA Mobile Gender Gap Report · OpenCelliD (cell towers, show where there is no signal) · Global Findex (financial inclusion, mobile money by gender) |
| C Maps, population, satellite | WorldPop · OpenStreetMap (offline maps) · VIIRS Nighttime Lights |
| D Country statistics, surveys | World Bank Data360 · World Development Indicators · World Bank Microdata Library · Humanitarian Data Exchange |

## Submission and judging

Before the weekend: application form on Hack-Nation's Global AI Hackathon site. **By the end of the weekend (3–4 Oct):**

1. **The prototype:** the working tool, with code or a link to it.
2. **A video, 2 to 5 minutes. Entries without it will not make the shortlist.** It must cover:
   - **Problem statement**, one sentence: *Because of this tool, \[user\] will \[action\] by \[when\] that they would otherwise \[not do / do late / do worse\]; we know because \[evidence\].*
   - **AI capabilities:** what the tool does with AI and why a simpler tool (SMS, spreadsheet, search) would not do the same job; mention the guardrails.
   - **Tool demo:** clear end-to-end user journey (slide deck or screen recording).
   - **The gap addressed:** where the tool sits in the user's day (when they open it, what they do, what happens next); for technical builds, the tech stack.
   - **Your take:** what localizing AI development means to you.

**Judging criteria:**

| Criterion | Weight | Question |
| --- | --- | --- |
| The built solution (Small AI fidelity) | 25% | Does it work end to end within the sector's constraints? |
| Development relevance and impact | 20% | Is it a real problem from the brief, and does the outcome matter to the person it is built for? |
| Data grounding | 15% | Does it address an identified data gap; is the data modelling sound? |
| Evidence it works | 15% | Does it fit the sector's challenges; does it add other constraints? |
| Clarity, design, inclusivity, value proposition for AI | 15% | What does the AI do, and would a simpler tool do the same job? |
| Scalability, replicability, what happens next | 10% | Could another setting reuse it? |
| Responsible AI, data and safety | **Pass/fail** | Are the limits respected; is the account of privacy, consent, bias and human oversight credible? |

**How pass/fail works:** A confident wrong answer is costly when it touches access to essential services or livelihoods. Every entry needs a fail-safe: the AI signposts to a decision-maker when its data is not enough (*“not sure — ask a person”*), and a human stays in the loop where relevant.

## Our first idea: Field Voice (working title)

**In one line:** A crowdsourced voice field diary. Farmers report what they see; AI turns thousands of calls into patterns; the extension officer checks and releases answers, often a neighbour's proven tip.

**How it works:**

1. **Evening call:** Noor calls a number on her own phone and describes what she saw in the field, in \[local language\]. Normal mobile network, no internet. (Evening, because by day the phone stays at the house.)
2. **AI transcribes and sorts:** a small model runs **offline on the extension officer's or cooperative's laptop**: speech-to-text, then sorting into a **fixed list of categories** (crop, problem, place, date).
3. **AI finds patterns:** e.g. many farms on one slope reporting the same symptom after rain.
4. **Officer checks:** one overview instead of 5,000 recordings. Only he releases answers or warnings.
5. **Answer to Noor** by call-back or SMS in her language.

**When Noor gets feedback:**

| When | What | Who decides |
| --- | --- | --- |
| Immediately, during the call | Confirmation; if an officer-approved answer already exists, it is played right away | Officer approved it earlier; AI only matches |
| Next evening | New questions go into the officer's daily overview; answer by call-back or SMS | Officer |
| As a warning | If a pattern appears across farms, the officer warns all affected farms | Officer |
| No answer available | *“There is no checked answer for this yet. The officer will get back to you.”* (fail-safe) | System, then officer |

On her next call the system asks whether the last tip helped, so the officer learns which tips work.

**Devices:** Noor needs no app (basic phone: calls, SMS). The AI runs on a device the cooperative or officer already has. The daughter's smartphone is optional on weekends (e.g. photos). WhatsApp is not the core: it needs internet.

**How it meets the rules:** device she already has · core offline (GSM call/SMS, offline model) · small model on a laptop · local language at the core · human decides, fail-safe built in · AI is necessary (no officer can listen to thousands of recordings or spot patterns across them).

**Evidence for the problem (outside the brief):** Kenya has about 1 extension officer per 5,000 farmers; FAO recommends 1:400 (The Standard, Kenya). A study of three East African coffee mountain regions names the lack of mutual learning between farmers and external agents as a key constraint (Ecology & Society 27(4), 2022).

**Data we would build with:** Mozilla Common Voice and Meta MMS for speech; sample diary entries we generate, **labelled as synthetic**. Gaps to state: no real farmer recordings, dialects, background noise, under-represented voices; patterns are only as good as participation.

**Privacy:** consent on the first call; the officer sees the village, not the name; tips are shared anonymously unless the farmer agrees otherwise.

**Who runs it:** the cooperative and the extension service, not a start-up. Possible funding: cooperative contribution per kg delivered, buyers or exporters (quality and traceability data), extension budget, donor start-up funding; Noor pays nothing. Contributors could get recognition or airtime credit.

**Prior art, our lesson:** WeFarm (2010–2022) ran a peer-to-peer SMS Q&A network for smallholders in Kenya, Uganda and beyond with over a million users and ML-based matching. It shut down in 2022 after its marketplace closed and it could not raise further funding. Our differences: voice instead of text, offline instead of central servers, officer verification, run by local institutions.

**Open points:**

- Name the local language and check speech-recognition quality for it
- Cold start: seed with the officer's advice and extension material
- How fast can the officer review? Assumption: once a day
- Where exactly the AI runs in the demo (laptop or Raspberry Pi)
- Demo: 3–5 synthetic voice entries → transcription → categories → pattern overview → officer release → answer to Noor, plus one deliberate fail-safe case
- Pitch deck exists (3 slides, English) with a \~3-minute script in the speaker notes

# The 100 most popular MIDI controllers

Which controllers to draw next (CL-74), most popular first. **Drawn** names
the file in this folder; a blank means nobody has drawn it yet. Every
drawing takes its numbers from the maker's own manual or files, cited in its
header; see README.md to add one.

Also drawn, though not in the 100: Arturia MiniLab mkII
(`arturia-minilab-mk2`), M-Audio Keystation 61es (`m-audio-keystation-61es`),
Akai LPD8 mk2 (`akai-lpd8-mk2`), Novation Launchkey Mini mk3
(`novation-launchkey-mini-mk3`), Nektar Impact LX25+
(`nektar-impact-lx25-plus`).

Read but not drawn, because the maker publishes no factory numbers for them:
Akai MPK Mini IV (its guide gives the layout and the port name, "MPK Mini IV
MIDI Port", but no notes or CCs), Korg nanoKONTROL2 (only its Native KORG
mode numbers are published), Novation Launch Control XL mk2 (the templates
"output a fixed set of MIDI CCs" that no document lists), Arturia BeatStep Pro
(its manual lists the controller defaults only as "Varies"), Novation FLkey
Mini (its Custom modes' defaults aren't listed), Akai MPK Mini Play MK3 (no
numbers in its guide), Novation Launchpad Pro MK3 (only Programmer mode is
documented), Korg nanoPAD2 (no defaults table in the guide read), Elektron
Digitakt II (its knobs change numbers with the page and send nothing unless
Encoder Dest is set to INT + EXT; the default isn't stated), Teenage
Engineering OP-XY and OP-1 Field (the guides list the CCs they receive, not
what their knobs send), M-Audio Oxygen 49 MKV (preset
contents not listed), Studiologic SL88 mk2 (stick and pedal functions are
settings without stated defaults). Alesis V25 MKII: its MKII guide wasn't
found, and the V-series guides give no knob or pad defaults, so only the
V49 MKII's keys and wheels are drawn. Nektar SE25/SE49/SE61:
Nektar's guides return 404 and weren't found elsewhere.

Also read (2026-12-29) and not drawn, for the same reason: Native Instruments
Maschine MK3 (its MIDI template is made in Controller Editor, whose manual
doesn't list the factory one), Akai MPC Sample, MPC One and MPC Live (their
guides describe the MIDI settings and pad note maps to choose from, not the
numbers they start with), Akai MPX8 (its chart gives channel 10, but a pad's
note is set per kit), Behringer FCB1010 (the guide gives the default channel
and no CC table), Donner N-25 (the guide calls its range "C3-C5" without
saying which C is 60, and lists a modulation default of 64 with no control
named), Ableton Push 3 and Move (no note or CC table found), Melbourne
Instruments Roto-Control (no default numbers found). Nektar Pacer: its default
preset sends program changes, which a drawing can't hold.

Maker's numbers not found or not reachable on 2026-12-29, only other people's
copies or nothing: Synido TempoPad P16 and TempoKEY, M-VAVE SMK-37 (original),
SMK-25, SMC-PAD and SMC-Mixer, midiplus AKM320, Behringer X-Touch (its
MIDI-mode document returns a server error), Akai MIDImix, Native Instruments
Maschine Mikro MK3, ESI Xkey, Intuitive Instruments Exquis, Nektar Impact
GX49 mk3. Not looked for yet: the Umelody controllers, M-VAVE Chocolate Plus,
Rockville M25, DaierTek, RockJam RJMK25, Donner STARRYCTRL and STARRYKEY-37
PLAY, Akai MPC Key 37.

Drawn in part, because the guide lists only some numbers: Donner STARRYPAD
(pads), Novation FLkey 2, M-Audio Oxygen Pro, Alesis Vortex Wireless 2 and
Behringer Swing (keys, wheels or strips, pedal or volume). Each file says what
it leaves out.

Every drawing's layout was checked against the maker's or a dealer's
product photo on 2026-12-24, 2026-12-25 or 2026-12-29, cited in its header. Photos can't
show note numbers: where a manual doesn't give a keyboard's default range,
the file says the range is a convention.

Read but not yet drawn, for want of a source: Akai MPK Mini Plus (the guide
gives no knob or pad defaults, and dealers now picture only the Plus II,
which is laid out differently); Arturia KeyLab 88 mk3 (its manual wasn't
found; the KeyLab 61 mk3 is drawn from the shared mk3 manual).

Compiled 2026-12-23.

## Method

This is a composite of sales and popularity signals gathered on 2026-12-23. No single public chart covers keyboards, pads, control surfaces and grooveboxes together, so the order below is a judgment that weighs these sources:

1. **Amazon US Best Sellers, "Computer Recording MIDI Controllers"** (node 11973721), ranks 1–100, read live on 2026-12-23. This is the backbone for the budget and mainstream end. I dropped non-controllers from that list (cases, digital saxophones, game pads, page turners, a TourBox editing controller). Product-page Best Sellers Ranks fill in models that aren't on the list. Amazon shares one rank across a variation family: the Launchkey MK4 sizes all show #4, MiniLab 3 and MiniLab 37 both show #3, and the Launchpad family shows #10. Those ranks therefore count the family, not the single model.
2. **Thomann (thomannmusic.com)**, read 2026-12-23: the numbered "Top Sellers" and "Currently Popular" boxes on *Master Keyboards*, *Controllers* and *Synthesizers*, and the default category order on *All master keyboards*, *DAW Controllers* and *Groove Boxes*. The default order looks like a best-seller order but isn't labelled, so it counts as weaker evidence.
3. **Reverb year-end best-seller charts**, covering new and used sales. The 2025 charts (MusicRadar, 10 Dec 2025) have a "drum machines, samplers and controllers" top 20 and a "synths" top 20. For 2026 (Jan 1 – Nov 30), only part of the "Top 30 Electronic Gear" list has been reported (MusicRadar, 17 Dec 2026; Sonicstate, RA). Reverb's own pages blocked automated reading.
4. **Supporting sources:** ASInsight's estimate of Amazon units sold per month (July 2026), and the picks in MusicRadar's *Best MIDI keyboards 2026* (updated 17 Nov 2026) and *Best MIDI pad controllers* guides.

The order is a weighted judgment:
- A model that ranks high on two or more channels sits above one that is strong on only one.
- An Amazon top-10 placement on its own lands at roughly rank 15–40, because Amazon over-represents cheap direct-to-consumer brands (Donner, M-VAVE, Synido, Umelody).
- Grooveboxes and synths are included only if people commonly use them as USB MIDI controllers or sequencers, and they rank on Reverb or Thomann sales.

Sweetwater, Reverb's live 90-day pages and Amazon UK/DE refused automated access, so they aren't used.

**Abbreviations used in the table:**
- **AMZ** — Amazon US Computer Recording MIDI Controllers best-seller rank
- **AMZ-BSR** — Best Sellers Rank on the product page (category named)
- **TH-K / TH-C / TH-S** — Thomann Master Keyboards, Controllers and Synthesizers. "Top" is a numbered Top Seller; "pop" is the Currently Popular box; "cat" is the default category order.
- **TH-DAW / TH-G** — Thomann DAW Controllers and Groove Boxes default category order
- **RV25** — Reverb 2025 charts: DSC = drum machines/samplers/controllers, SY = synths
- **RV26** — Reverb 2026 electronic gear chart (partial)
- **ASI** — ASInsight Amazon units per month, July 2026
- **MR** — MusicRadar guides

### Where the two M-VAVE models land

- **M-VAVE SMK-37:** #41 overall.
  - The 37-key, 16-pad original (model SMK37, ASIN B0FG1HB8GZ) is **#22** on Amazon US Computer Recording MIDI Controllers and #4,315 in all of Musical Instruments.
  - The newer SMK-37 Pro/Elite listings share one rank, **#47**, which places them **#67** overall. Another Pro listing is #75.
  - It doesn't appear on Thomann's or Reverb's charts.
- **M-VAVE FM-1:** #26 overall.
  - On Amazon it is a tabletop synth, not a "MIDI controller". It holds **#2** in Amazon US *Tabletop Synthesizers* (white listing), and other colour listings sit at #4, #7, #8 and #16.
  - It is **joint #6 on Reverb's 2026 best-selling electronic gear chart**, tied with the Roland TR-8S. MusicRadar notes it has only been out since June.
  - Its controller use comes from its 27 keys and its USB/Bluetooth/TRS MIDI.

## Ranking

| # | Maker + model | Type | Drawn | Popularity evidence |
|---|---|---|---|---|
| 1 | Akai Professional MPK Mini IV | 25 mini keys + 8 pads + knobs |  | AMZ-BSR #1 Computer Recording MIDI Controllers (grey); ASI 1,000 + 700/mo (black + grey, #1 MIDI keyboard); TH-K Top #2 (black) and #3 (grey); MR "best beginner" |
| 2 | Akai Professional MPK Mini MK3 | 25 mini keys + 8 pads + knobs | `akai-mpk-mini-mk3` | AMZ #1 (listing titled MK3); ASI 300/mo; RV25 DSC #15; Thomann Top Sellers #2 in an earlier snapshot |
| 3 | Arturia MiniLab 3 | 25 mini keys + 8 pads + knobs/faders | `arturia-minilab-3` | AMZ #3 (+ #24 mint edition, #69 bundle); TH-K Top #8; TH-K pop #9 |
| 4 | Novation Launchkey Mini MK4 (25/37) | 25/37 mini keys + 16 pads + knobs | `novation-launchkey-mini-25-mk4`, `novation-launchkey-mini-37-mk4` | AMZ #4; MR "best for Ableton"; TH bargains (Mini 37 MK4) |
| 5 | Novation Launchkey 49 MK4 | 49 keys + pads + knobs/faders | `novation-launchkey-49-mk4` | TH-K Top #4, pop #2; AMZ-BSR #4 (MK4 family) |
| 6 | Akai Professional MPK Mini Plus / Plus II | 37 mini keys + pads + sequencer, CV |  | AMZ #21; ASI 600/mo; TH-K pop #6; TH-K cat #4 (Plus II); AMZ-BSR #2 DAW Controllers (Plus II) |
| 7 | Akai Professional APC mini MK2 | 8×8 pad grid + 9 faders | `akai-apc-mini-mk2` | AMZ #7; TH-C Top #2 |
| 8 | Novation Launchkey 61 MK4 | 61 keys + pads + knobs/faders | `novation-launchkey-61-mk4` | TH-K Top #5, pop #3; AMZ-BSR #4 (MK4 family) |
| 9 | M-Audio Keystation 49 MK3 | 49 keys, minimal controls | `m-audio-keystation-49-mk3` | AMZ #6; TH-K Top #9 |
| 10 | Native Instruments Kontrol S88 MK3 | 88 weighted keys + knobs/screen | `native-instruments-kontrol-s88-mk3` | TH-K Top #1, cat #1 |
| 11 | Novation Launchpad Mini MK3 | 8×8 pad grid | `novation-launchpad-mini-mk3` | AMZ #10; TH-C Top #6 |
| 12 | Akai Professional MPK Mini Play MK3 | 25 mini keys + pads + speaker |  | AMZ #9; ASI 300/mo; TH-K pop #18 |
| 13 | Novation Launch Control XL 3 | knobs + faders | `novation-launch-control-xl-3` | TH-C Top #1, pop #1; AMZ #33 |
| 14 | Ableton Push 2 | 8×8 pad grid + encoders | `ableton-push-2` | RV25 DSC #1; RV26 #2 (mostly used sales) |
| 15 | Arturia MicroFreak | synth, 25-key touch keyboard, MIDI out | `arturia-microfreak` | RV25 SY #1; AMZ-BSR #10 Synthesizer & Workstation Keyboards |
| 16 | Teenage Engineering EP-133 K.O. II | groovebox/sampler, 12 pads | `teenage-engineering-ep-133` | RV25 DSC #5; RV26 #3 (MusicRadar); AMZ-BSR #3 Audio Samplers |
| 17 | Donner STARRYPAD (16 pads, 2 faders) | 16 pads + faders/knobs | `donner-starrypad` | AMZ #2 (+ other Donner pad listings at #19, #29) |
| 18 | Akai Professional MPD218 | 16 pads + knobs | `akai-mpd218` | AMZ #8 |
| 19 | Roland SP-404MKII | sampler, 16 pads (MIDI out) | `roland-sp-404mkii` | RV26 #1; RV25 DSC #2; TH-S pop #10 |
| 20 | Donner DMK-25 Pro | 25 mini keys + 8 pads + OLED | `donner-dmk-25-pro` | AMZ #5; Walmart best seller |
| 21 | Arturia KeyStep Pro | 37 keys + 4-track sequencer, CV | `arturia-keystep-pro` | MR "best overall"; RV25 DSC #13; TH-K cat #15 |
| 22 | Native Instruments Kontrol S49 MK3 | 49 keys + knobs/screen | `native-instruments-kontrol-s49-mk3` | TH-K Top #6, cat #10 |
| 23 | Arturia KeyLab 61 mk3 | 61 keys + pads/faders/knobs | `arturia-keylab-61-mk3` | TH-K Top #7 (white), pop #7/#8 (Ultra/black); AMZ #31 |
| 24 | Novation Launchpad X | 8×8 pressure pads | `novation-launchpad-x` | MR pad guide #1; TH-C pop #23; AMZ-BSR #10 (Launchpad family) |
| 25 | Elektron Digitakt / Digitakt II | groovebox/sampler, MIDI sequencer |  | RV25 DSC #3 and #6; RV26 top 5; TH-S Top #2 (II) |
| 26 | **M-VAVE FM-1** | pocket FM synth, 27 keys, USB/BT/TRS MIDI | `m-vave-fm-1` | RV26 joint #6; Amazon Tabletop Synthesizers #2 (+ #4, #7, #8, #16 colour listings) |
| 27 | Arturia KeyLab Essential mk3 (49/61) | keys + pads/faders | `arturia-keylab-essential-49-mk3`, `arturia-keylab-essential-61-mk3` | AMZ #15; TH-K pop #13, cat #11 |
| 28 | Arturia KeyStep 37 / KeyStep mk2 | 32/37 slim keys + sequencer, CV | `arturia-keystep-37` (the KeyStep 37) | RV25 DSC #20; TH-K cat #6 (KeyStep 37 mk2); Thomann KeyStep in blowout Top Sellers |
| 29 | Akai Professional LPK25 (MKII) | 25 mini keys | `akai-lpk25-mk2` (the mk2) | AMZ #14; TH-K pop #21 |
| 30 | Native Instruments Maschine MK3 | 16 pads + screens |  | RV25 DSC #9; MR pad guide #3; TH-DAW #25 |
| 31 | Arturia BeatStep Pro | 16 pads + sequencer, CV |  | RV25 DSC #11; MR pad guide #4; AMZ-BSR #101 |
| 32 | Teenage Engineering OP-1 / OP-1 Field | synth/sampler, 24 keys |  | RV25 DSC #4 (OP-1), #10 (Field); RV26 #8 |
| 33 | M-Audio Oxygen 49 MKV | 49 keys + pads/faders |  | AMZ #16 |
| 34 | Akai Professional MPC Sample | sampler, 16 pads |  | TH-S Top #1, pop #1; AMZ-BSR #1 Audio Samplers; RV26 #12 |
| 35 | Akai Professional MPC One / One+ / One G2 | standalone MPC, 16 pads |  | RV25 DSC #17/#19; TH-S Top #9 (G2) |
| 36 | Akai Professional MPC Live II / III | standalone MPC, 16 pads |  | RV25 DSC #8 (Live II); TH-S Top #4, pop #2 (Live III) |
| 37 | Synido TempoPad P16 | 16 pads |  | AMZ #11 |
| 38 | Donner N-25 | 25 mini keys |  | AMZ #12 |
| 39 | Umelody wireless 16-pad controller | 16 RGB pads, BT |  | AMZ #13 |
| 40 | Arturia MiniFreak | 37-key synth, MIDI out | `arturia-minifreak` | RV25 SY #3; AMZ-BSR #12 Synth & Workstation Keyboards; TH-S pop #14 |
| 41 | **M-VAVE SMK-37** (original, 16 pads) | 37 mini keys + 16 pads, BT |  | AMZ #22 (model SMK37; #4,315 in Musical Instruments) |
| 42 | M-VAVE Chocolate Plus | 4-button wireless foot controller |  | AMZ #17 (+ #23, #56, #88 variant listings) |
| 43 | Korg nanoKONTROL2 | 8 faders + 8 knobs |  | AMZ #35 (black), #38 (white); TH-C pop #24 |
| 44 | Synido 25-key wireless keyboard (TempoKEY) | 25 keys + 8 pads, BT |  | AMZ #18 |
| 45 | Novation FLkey Mini / FLkey 2 Mini | 25 mini keys + 16 pads |  | AMZ #73; AMZ-BSR #21 MIDI Keyboards (FLkey 2 Mini); MR "best for FL Studio"; TH-K pop #12 |
| 46 | Ableton Push 3 | 8×8 pads, standalone option |  | TH-G #18; AMZ-BSR #15 DAW Controllers |
| 47 | Ableton Move | 32 pads, standalone |  | RV25 DSC #12; TH-G #13 |
| 48 | Akai Professional APC40 MKII | 5×8 clip grid + faders | `akai-apc40-mkii` | TH-C Top #9; AMZ-BSR #3 DAW Controllers |
| 49 | PreSonus ATOM | 16 pads + knobs | `presonus-atom` | AMZ #34 |
| 50 | Umelody JP-1 | 16 RGB pads, wireless |  | AMZ #20 |
| 51 | Umelody JK-25 | 25 keys + 8 pads, wireless |  | AMZ #25 |
| 52 | M-VAVE SMC-PAD | 16 pads + knobs, BT |  | AMZ #26 (+ #42 and #93 newer listings) |
| 53 | Arturia MicroLab mk3 | 25 mini keys | `arturia-microlab-mk3` | AMZ #30; TH-K cat #43 |
| 54 | Arturia MiniLab 37 | 37 mini keys + pads | `arturia-minilab-37` | TH-K cat #17; AMZ-BSR #3 (MiniLab family) |
| 55 | midiplus AKM320 | 32 mini keys |  | AMZ #32 (black), #48 (white) |
| 56 | M-VAVE SMK-25 (8 or 16 pads) | 25 mini keys + pads, BT |  | AMZ #36, #92; an older snapshot showed #13 |
| 57 | Nektar SE25 | 25 mini keys |  | MR "best budget"; TH-K pop #17 |
| 58 | Nektar SE61 / SE49 | 61/49 keys |  | AMZ #37 (SE61), #49 (SE49) |
| 59 | Behringer X-Touch | motorised-fader DAW surface |  | TH-C Top #5; TH-DAW #1 |
| 60 | Akai Professional MIDImix | faders + knobs |  | TH-C pop #6; TH-DAW #13 |
| 61 | Rockville M25 | 25 keys, BT |  | AMZ #40 |
| 62 | Alesis Vortex Wireless 2 | keytar controller | `alesis-vortex-wireless-2` | AMZ #41; TH bargains |
| 63 | DaierTek 25-key mini | 25 mini keys + 8 pads, BT |  | AMZ #39 |
| 64 | RockJam RJMK25 | 25 keys + pads |  | AMZ #44 |
| 65 | Native Instruments Maschine Mikro MK3 | 16 pads |  | TH-DAW #26; AMZ-BSR #39 DJ Controllers |
| 66 | Novation Launchpad Pro MK3 | 8×8 pads + sequencer |  | Thomann.de controllers Top Sellers (search snippet); AMZ-BSR #10 (Launchpad family) |
| 67 | **M-VAVE SMK-37 Pro / Elite** | 37 keys + 16 pads, FM synth (Pro) | `m-vave-smk-37-pro` | AMZ #47 (Pro/Elite share one rank); another Pro listing #75 |
| 68 | Korg nanoKEY2 | 25 slim keys | `korg-nanokey2` | AMZ #51 |
| 69 | Native Instruments Komplete Kontrol M32 | 32 mini keys | `native-instruments-komplete-kontrol-m32` | AMZ #55; TH-K cat #18 |
| 70 | Novation FLkey 2 49/61 | 49/61 keys + pads | `novation-flkey-2-49`, `novation-flkey-2-61` | TH-K pop #14 (61), cat #30 (49) |
| 71 | Novation Launchkey 37 MK4 | 37 keys + pads | `novation-launchkey-37-mk4` | TH-K pop #10, cat #39 |
| 72 | Donner STARRYCTRL | wireless fader/knob mixer controller |  | AMZ #58 |
| 73 | M-VAVE SMC-Mixer | 8 faders + 43 buttons, BT |  | AMZ #68 |
| 74 | Korg nanoKEY Fold | 25 foldable keys | `korg-nanokey-fold` | AMZ #66 |
| 75 | Korg nanoPAD2 | 16 pads + XY pad |  | AMZ #72 |
| 76 | Donner STARRYKEY-37 PLAY | 37 keys + sounds |  | AMZ #74 |
| 77 | Arturia BeatStep | 16 pads + 16 encoders, sequencer | `arturia-beatstep` | AMZ #76 |
| 78 | Behringer FCB1010 | MIDI foot controller |  | AMZ #63 |
| 79 | Akai Professional MPX8 | 8 sample pads |  | AMZ #84 |
| 80 | ESI Xkey 25 / 37 | slim keys, poly aftertouch |  | AMZ #85; TH bargains (Xkey 37) |
| 81 | Behringer X-Touch Mini | 8 encoders + buttons + fader | `behringer-x-touch-mini` | AMZ #94 |
| 82 | Melbourne Instruments Roto-Control | 8 motorised knobs |  | AMZ #95; TH-DAW #27 |
| 83 | Korg microKEY Air 25 | 25 keys, BT | `korg-microkey-25` | AMZ #98 |
| 84 | Nektar Pacer | MIDI footswitch controller |  | AMZ #100 |
| 85 | Expressive E Osmose (49/61) | MPE keyboard | `expressive-e-osmose-49` (the 49) | TH-K pop #20, cat #9; Thomann Top Sellers #1 in an earlier snapshot |
| 86 | Studiologic SL88 mk2 | 88 weighted keys |  | TH-K cat #5 |
| 87 | M-Audio Keystation 61 / 88 MK3 | 61/88 keys | `m-audio-keystation-61-mk3`, `m-audio-keystation-88-mk3` | TH-K cat #21 / #23 |
| 88 | M-Audio Oxygen Pro 49/61/Mini | keys + pads | `m-audio-oxygen-pro-49`, `m-audio-oxygen-pro-61` (not the Mini) | TH-K pop #24, cat #29 / #38 |
| 89 | Behringer Swing | 32 keys + sequencer, CV | `behringer-swing` | TH-K pop #16, cat #25 |
| 90 | Intuitive Instruments Exquis | hex MPE pad grid |  | TH-K hot deals; cat #27 (Exquis+) |
| 91 | Novation Launch Control 3 | knobs + faders | `novation-launch-control-3` | TH-C pop #14 |
| 92 | Novation Circuit Tracks | groovebox, 32 pads | `novation-circuit-tracks` | TH-G #15; AMZ-BSR #18 Tabletop Synthesizers |
| 93 | Korg Minilogue XD | 37-key synth, MIDI out | `korg-minilogue-xd` | RV25 SY #6 |
| 94 | Teenage Engineering OP-XY | groovebox/synth, MIDI sequencer |  | TH-G #12 |
| 95 | Roland TR-8S | drum machine, MIDI out | `roland-tr-8s` | RV25 DSC #7; RV26 joint #6 |
| 96 | Akai Professional MPC Key 37 (G2) | 37-key MPC |  | TH-S pop #6 |
| 97 | Nektar Impact GX49 mk3 / LX25 | keys + pads/knobs |  | TH-K cat #33 (GX49 mk3); Hip-hop Makers' Amazon best-seller roundup (LX25+, undated) |
| 98 | Arturia KeyLab 88 mk3 | 88 keys + controls |  | TH-K cat #47 |
| 99 | Novation Launchkey 88 MK4 | 88 keys + controls | `novation-launchkey-88-mk4` | TH bargains; AMZ-BSR #4 (MK4 family) |
| 100 | Alesis V25 / V49 | keys + pads | `alesis-v49-mkii` (V49 only) | Hip-hop Makers' Amazon best-seller roundup (undated); widely owned older line |

## Sources (all read 2026-12-23 unless noted)

- Amazon US Best Sellers, Computer Recording MIDI Controllers, pages 1–2: https://www.amazon.com/gp/bestsellers/musical-instruments/11973721
- Amazon US Best Sellers, Tabletop Synthesizers: https://www.amazon.com/gp/bestsellers/musical-instruments/11974471
- Amazon US product pages (Best Sellers Rank), e.g. M-VAVE SMK-37 B0FG1HB8GZ, SMK-37 Pro B0GXTXC69H, SMK-37 Elite B0GXTZMMHZ, FM-1 B0H7R6RGBM, MPK Mini IV B0FT3C66LB, MicroFreak B07NC254QQ, EP-133 B0GJFH9V6W, MPC Sample B0GNMZB7GB
- Thomann, Master Keyboards (Top Sellers, Currently Popular): https://www.thomannmusic.com/midi_master_keyboards.html
- Thomann, all master keyboards: https://www.thomannmusic.com/all-products-from-the-category-midi-master-keyboards.html
- Thomann, Controllers (Top Sellers, Currently Popular): https://www.thomannmusic.com/controllers1.html
- Thomann, DAW Controllers: https://www.thomannmusic.com/daw_controllers.html
- Thomann, Synthesizers (Top Sellers, Currently Popular): https://www.thomannmusic.com/synthesizers.html
- Thomann, Groove Boxes: https://www.thomannmusic.com/groove_boxes.html
- MusicRadar, Reverb's best-selling synths, samplers and drum machines of 2025 (10 Dec 2025): https://www.musicradar.com/music-tech/ableton-and-arturia-reign-supreme-as-reverb-reveals-best-selling-synths-samplers-and-drum-machines-of-2025
- MusicRadar, "This $50 synth just crashed Reverb's 2026 bestsellers list" (17 Dec 2026): https://www.musicradar.com/music-tech/this-usd50-synth-just-crashed-reverbs-2026-bestsellers-list-and-its-only-been-out-for-six-months
- Sonicstate, Reverb's Bestselling Electronic Gear of 2026 (17 Dec 2026): https://sonicstate.com/news/2026/12/17/reverbs-bestselling-electronic-gear-of-2026/
- Resident Advisor news on the 2026 Reverb list (16 Dec 2026): https://ra.co/news/86607
- Reverb's own 2026 list (blocked to automated reading): https://reverb.com/featured/reverbs-bestselling-gear-of-2026
- ASInsight, Amazon US "midi controller" sales estimates (July 2026): https://www.asinsight.com/report/US/midi-controller
- MusicRadar, Best MIDI keyboards 2026 (updated 17 Nov 2026): https://www.musicradar.com/news/the-best-midi-keyboards
- MusicRadar, Best MIDI pad controllers: https://www.musicradar.com/news/the-best-midi-pad-controllers
- Hip-hop Makers, best-selling Amazon MIDI keyboards (undated): https://hiphopmakers.com/best-midi-controller-keyboards
- Not usable (blocked to automated access): Sweetwater, Reverb's live best-seller pages, Amazon UK/DE.

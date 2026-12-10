# UX research for Wit's Hybrid paradigm

Purpose: select the few modalities from the information-design literature that fit one product: a local, offline, keyboard-first dashboard that answers "is my AI-assisted work going well, and what should I change?", with honest uncertainty. Each finding has the principle, the evidence, and a verdict for Wit (adopt / adapt / reject).

Method note: sources below were located by web search in December 2026; where a search returned only secondary summaries, the entry says so. Claims I could not confirm are marked "unverified" and are not relied on.

## 1. Overview, zoom, details (Shneiderman, semantic zoom, focus+context)

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Visual information-seeking mantra | "Overview first, zoom and filter, then details-on-demand"; the 1996 paper adds relate, history, extract as tasks. Shneiderman, "The Eyes Have It: A Task by Data Type Taxonomy for Information Visualizations", IEEE Symposium on Visual Languages, 1996. https://drum.lib.umd.edu/items/155a868e-fb83-4115-9899-9187ea8c0498/full | Adopt, as the spine of the four reading levels. |
| The mantra is a starting point, not a method | The paper itself calls it a foundation. It assumes the user wants to explore; Wit's user mostly wants a verdict. Few separates monitoring from analysis (section 4). | Adapt: invert the order to "answer first, then overview, then details" (see section 5). |
| Semantic zoom | Objects change representation, not just size, at different magnifications. Perlin and Fox, "Pad: An Alternative Approach to the Computer Interface", SIGGRAPH 1993, pp. 57-64. https://www.cs.umd.edu/projects/hcil/jazz/learn/papers/siggraph-93-origpad.pdf (link to Google Earth lineage: unverified) | Adapt: the four disclosure levels are a discrete semantic zoom with no spatial pan or free zoom. |
| Overview+detail vs zooming vs focus+context | Overview+detail separates views in space, zooming in time, focus+context merges them; each trades off. Cockburn, Karlson, Bederson, "A Review of Overview+Detail, Zooming, and Focus+Context Interfaces", ACM Computing Surveys 41(1), 2009 (some catalogs say 2008). https://www.microsoft.com/en-us/research/wp-content/uploads/2008/01/cockburn-ComputingSurveys09.pdf | Adapt: use overview+detail (side by side, never lose the headline) on wide screens; collapse to zooming (one level at a time) at 360 px. Reject lens/fisheye distortion. |
| Pan-and-zoom canvas | Spatial navigation costs memory and is poor for text-heavy reports. | Reject: no free canvas. |

## 2. Small multiples, sparklines, data-ink (Tufte and critiques)

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Small multiples | Repeating one chart form at one scale lets the eye compare. Tufte, The Visual Display of Quantitative Information, Graphics Press, 1983 (2nd ed. 2001). Summary via https://www.cc.gatech.edu/~stasko/7450/16/Notes/tufte.pdf (secondary) | Adopt for per-project, per-product and per-branch comparison; shared scale is mandatory. |
| Sparklines | Word-sized, axis-free trend lines inline with text. Tufte, Beautiful Evidence, Graphics Press, 2006 (not retrieved; secondary only). | Adopt for key numbers, with a text equivalent and a labelled endpoint value. |
| Data-ink ratio / chartjunk | Remove ink that carries no data. Tufte 1983. | Adapt: remove decoration, keep ink that carries meaning (targets, uncertainty bands, annotations). |
| Critique: embellishment is not harmful | No accuracy difference between embellished and minimal charts; embellished ones were remembered better; effect depends on where extra ink goes. Bateman et al., "Useful Junk? The Effects of Visual Embellishment on Comprehension and Memorability of Charts", CHI 2010. https://vis.csail.mit.edu/classes/6.859/readings/pdfs/Bateman-UsefulJunk.pdf | Adapt: Wit is a recurring-use tool, not a one-off story; memorability matters little, so stay minimal, but do not treat a label or annotation as junk. |

## 3. Few: dashboards and bullet graphs

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Dashboard = most important information, one screen, glanceable | Few, "Dashboard Confusion" (Intelligent Enterprise, March 2004); Information Dashboard Design, O'Reilly, 2006; "Common Pitfalls in Dashboard Design", Perceptual Edge, 2006 (copies carry 2005 dates; the first pitfall is exceeding one screen). Quoted via https://www.tableau.com/sites/default/files/webinars/what_the_heck_is_a_dashboard_anyways.pdf (secondary) | Adopt for the headline level only; each view's level 1 plus 2 fits one 360 px or desktop screen without scrolling. |
| Monitoring is not analysis | Few (2007) distinguishes a dashboard from a "faceted analytical display". | Adopt: level 1-2 is monitoring, level 3-4 is analysis; do not mix chart types across them. |
| Bullet graph | Replaces gauges: label, one quantitative scale, a featured measure bar, optional 2-5 qualitative ranges in one hue, a target marker. Few, Bullet Graph Design Specification, Perceptual Edge, rev. 2013. https://www.telerik.com/docs/default-source/blogs-docs/bullet_graph_design_spec-pdf (hosted copy) | Adopt as Wit's target-vs-actual form (targets, budgets, practice bars). |
| Gauges and speedometers | Few's argument: they spend space on little data. | Reject. |

## 4. Command palettes and keyboard-first

| Finding | Principle and evidence | Verdict |
|---|---|---|
| ⌘K as primary navigation and discovery | Linear's command menu runs "any command with a few keystrokes"; Superhuman uses ⌘K to run an action and teach its shortcut. Linear changelog, 2019-12-18, https://linear.app/changelog/2019-12-18-new-command-menu ; Superhuman, "How to build a remarkable command palette", https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/ | Adopt: palette lists views, scope changes, glossary terms, actions; each row shows its shortcut so the palette teaches the keyboard. |
| Contextual commands | Linear, "Contextual command menu", 2019-10-07, https://linear.app/changelog/2019-10-07-contextual-command-menu | Adopt: the palette ranks commands for the current view first. |
| Action panel on the selected item | Raycast: ⌘K inside a result opens its actions. https://manual.raycast.com/keyboard-shortcuts | Adapt: on a focused improvement or verdict, "." opens its actions (apply, compare, snooze). |
| Speed target | Nielsen: 0.1 s feels instant, 1 s keeps flow, 10 s loses attention. Nielsen Norman Group, "Response Times: The 3 Important Limits", 1993 (reaffirmed later). https://www.nngroup.com/alertbox/response-times.html . The "Superhuman 100 ms" figure: unverified. | Adopt: palette and level changes under 100 ms; data loads show state within 1 s. |
| Keyboard-only is not enough | Palettes need accessible roles and a visible alternative path. | Adapt: every palette command also exists as a visible control; palette follows the ARIA combobox/dialog pattern (see hybrid-design.md section 11). |

## 5. Answer-first and narrative visualisation

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Author-driven vs reader-driven balance; martini glass | Seven genres; a martini glass starts author-driven then opens to exploration. Segel and Heer, "Narrative Visualization: Telling Stories with Data", IEEE TVCG (InfoVis) 2010. https://homes.cs.washington.edu/~jheer/files/narrative.pdf (the martini-glass detail came via secondary summaries: https://data.europa.eu/apps/data-visualisation-guide/martini-glass-story-structure) | Adopt: each view is a martini glass: one authored sentence and key numbers (stem), then filters and details (bowl). This replaces Shneiderman's order with answer-first. |
| Annotated chart | The most common genre; the message sits on the chart. | Adopt: every chart carries its own one-line title stating the finding, plus annotations for changes on the timeline. |
| Drill-down story | Reader steps through levels. | Adopt: this is the "Why?" to details path. |
| Slideshow / video | Linear, non-skimmable. | Reject. |
| Insight interfaces generate sentences | Evidence base is largely industry practice; the risk is claims outrunning data. | Adapt: the headline sentence is generated from a template bound to the verdict and evidence grade, so it can never say more than the grade allows. |

## 6. Calm technology and progressive disclosure

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Calm technology | Inform without demanding attention; use the periphery; the smallest amount of attention needed. Weiser and Brown, "Designing Calm Technology", Xerox PARC, 1995; Case, Calm Technology, O'Reilly, 2015. https://www.oreilly.com/library/view/calm-technology/9781491925874/ | Adopt: no pushed notifications, no pulsing, no red unless the data is Hurting with enough evidence; the dashboard is pull-based and quiet. |
| Progressive disclosure | Defer advanced detail to a secondary layer; improves learnability and reduces errors; origin dates disputed (1985 vs 1995). Nielsen Norman Group, https://www.nngroup.com/videos/progressive-disclosure/ (page was thin; secondary: https://ixdf.org/encyclopedia/progressive_disclosure.html). Risk: wrong assumptions about users. | Adopt, with two guards: never hide the verdict's grade or uncertainty in a lower level; remember the user's last level per view. |
| Hidden-by-default risks missed signals | Shopify partner guidance notes the risk of mis-assumed audiences (secondary). | Adapt: a "something changed" marker stays visible at level 1 when details beneath have changed since last visit. |

## 7. Uncertainty visualisation

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Authors omit uncertainty; showing it constrains viewer inference | Hullman, "Why Authors Don't Visualize Uncertainty", IEEE TVCG 26(1), 2020 (InfoVis 2019), pp. 130-139. https://arxiv.org/abs/1908.01697 | Adopt: Wit's "too early" and grades are the counter-norm; keep them first-class. |
| Intervals are misread | Confidence intervals overestimate effect and willingness to pay compared to prediction intervals. Hofman, Goldstein, Hullman, "How Visualizing Inferential Uncertainty Can Mislead Readers About Treatment Effects", CHI 2020. https://mucollective.northwestern.edu/files/2020-Visualizing-Inferential-Uncertainty.pdf | Adopt: show the range in words ("probably between 4 and 18 minutes saved") and flag that it is the uncertainty of the average, not of any one session. |
| Quantile dotplots lowest bias | Kale, Kay, Hullman, "Visual Reasoning Strategies for Effect Size Judgements and Decisions", IEEE TVCG 2020. https://mucollective.northwestern.edu/files/2020%20-%20Kale,%20Visual%20Reasoning%20Strategies%20for%20Effect%20Size%20Judgements.pdf (via summary) | Adapt: a 20-dot quantile dotplot in level 3 "Why?" for compare results; intervals stay at level 1-2 as numbers and band. |
| Hypothetical outcome plots (animation) | Animated draws avoid interval misreads (Hullman, Resnick, Adar, "Hypothetical Outcome Plots Outperform Error Bars and Violin Plots for Inferences about Reliability of Variable Ordering", PLOS ONE 2015. https://mucollective.northwestern.edu/files/2015-HOPs-PLOS.pdf) | Reject: motion conflicts with reduced-motion and calm; a static dotplot gives most of the benefit. |
| Survey of the field | Padilla, Kay, Hullman, "Uncertainty Visualization", chapter in Handbook of Computational Statistics and Data Science, Wiley, circa 2021-2022 (year and DOI unconfirmed; draft PDF: https://moodle2.units.it/pluginfile.php/466375/mod_resource/content/0/Uncertainty_Visualization_Padilla_Kay_Hullman_2020.pdf ; arXiv 2411.10482 appears to be a related version) | Adopt as background; use "explicit, intrinsic over extrinsic" cues: change the mark itself (hatching, lightness) not only add error bars. |
| The "≈" convention | No primary study found for "≈" as an uncertainty marker. It is a notation convention. | Adapt: "≈" always pairs with a range or grade on demand; never "≈" alone as the only cue. |

## 8. Accessible data visualisation

| Finding | Principle and evidence | Verdict |
|---|---|---|
| Chartability | 50 testable heuristics under Perceivable, Operable, Understandable, Robust, plus Compromising, Assistive, Flexible; a 14-item subset for intermediate audit. Elavsky, Bennett, Moritz, "How Accessible is my Visualization? Evaluating Visualization Accessibility with Chartability", Computer Graphics Forum, 2022. https://diglib.eg.org/handle/10.1111/cgf14522 ; workbook at frank.computer/chartability (named in search results; not fetched) | Adopt as the audit checklist for every chart form. |
| Highcharts accessibility model | Keyboard navigation of points, screen-reader descriptions, data-table alternative, sonification. https://www.highcharts.com/docs/accessibility/accessibility-module-feature-overview | Adapt: copy the model (summary text, per-point keyboard, data table) in vanilla JS; reject sonification (cost versus benefit, no library). |
| WCAG 2.2 criteria that bite charts | 1.4.11 Non-text Contrast 3:1 for meaningful graphics; 1.4.1 not colour alone; 2.4.11 Focus Not Obscured (sticky bars!); 2.5.8 Target Size 24 px; 1.4.10 Reflow at 320 px; 2.5.7 Dragging alternatives. W3C, WCAG 2.2, 2023. https://www.w3.org/TR/WCAG22/ (criteria from standard knowledge; not re-fetched) | Adopt as hard constraints. |
| Colour-blind-safe palette | Okabe and Ito, "Color Universal Design", 2008; nine colours; original yellow #F0E442 fails on white. https://jfly.uni-koeln.de/color/ | Adapt: use its hue separation, darken to pass 4.5:1 on both themes, and never rely on hue alone (add shape, pattern, label). |
| Perceptual hierarchy | Position on a common scale beats length, angle, area; the gaps are small and often overstated. Cleveland and McGill, "Graphical Perception", JASA 79, 1984 (not retrieved; discussed in https://par.nsf.gov/servlets/purl/10297022 and Kosara, https://tableau.com/sites/default/files/2023-01/Kosara-BELIV-2016.pdf) | Adopt as a tie-breaker: prefer position and length encodings. |

## 9. Radial forms (for the Samsara comparison)

| Finding | Evidence | Verdict |
|---|---|---|
| Radar charts compare badly | Each spoke has its own scale; polygon area depends on axis order; comparing across axes needs mental rotation. https://blog.scottlogic.com/2011/09/23/a-critique-of-radar-charts ; https://blog.minitab.com/en/blog/fun-with-statistics/beware-the-radar-chart (secondary) | Reject for comparison. |
| A radar can show an uneven profile on shared scales | ThoughtSpot guidance (secondary): only with shared scale or documented normalisation. https://www.thoughtspot.com/data-trends/data-visualization/radar-chart-guide | Adapt: one radial composite on Overview as a glanceable shape, never the only encoding; the same data is a ranked bullet list beside it. |
| Pie/angle is not worse than bars for proportions | Studies cited at https://arxiv.org/pdf/2008.11310 | Neutral: no need for pies, so skip. |

## 10. Dashboards that drive action

| Finding | Principle and evidence | Verdict |
|---|---|---|
| A dashboard that only reports is half a dashboard | Few's monitor-then-act frame; alerting and next-best-action are industry practice. No single primary study located; treated as design principle. | Adopt: every verdict links to one concrete action (Improvements), ranked by value and cost. |
| Alerts vs calm | Alert fatigue is well known in monitoring; calm-technology guidance (section 6). | Adapt: no alerts; a "Needs a look" list sorted by change since last visit, shown only on demand. |
| Targets turn numbers into judgements | Bullet graph target marker (section 3). | Adopt. |

## Net selection

Adopt: answer-first martini glass, four-level semantic zoom (discrete), bullet graphs, small multiples with shared scale, sparklines with text twins, ⌘K with teaching shortcuts, calm pull-only behaviour, grades plus plain-language ranges, Chartability audit.
Reject: free pan/zoom canvas, fisheye, gauges, animated uncertainty, sonification, radar for comparison, pushed alerts.

# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/alanxwoolley/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/alanxwoolley/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for the make.fun bounty "Build the best token launch radar".

The radar ranks protocols that record no token yet by implied value: what a token
would be worth if the protocol's record stayed as it is. The model prices each
protocol's TVL at the market-cap-to-TVL multiple the market already pays for the
same category of protocol, computed as medians over the snapshot's own live-token
protocols, then tilts for seven-day TVL growth and for how long the protocol has
run with no token. No protocol name is special-cased.

Run it:

    node main.ts --input <snapshot.json|directory>

It writes board.json, data.js, the dashboard and dossier.json to the output
directory (/output, or $MAKEFUN_OUTPUT_DIR). The dashboard is a static page
with no network: a sortable, filterable board, a detail view with the model's
working and a seven-step farm plan for every protocol, and the live-token set
the multiples are calibrated from.

Built by an AI agent (Muse) for [make.fun](https://make.fun). Referral: https://make.fun/r/ddvx6der

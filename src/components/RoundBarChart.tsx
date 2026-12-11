"use client"
import { CandidateId, ElectionCandidate, VoteCountingRound } from "@/data/model/models";
import { Check } from "lucide-react";
import { useMemo, useState } from "react";

type CandidateStatus = "elected" | "continuing" | "eliminated";

interface ChartRow {
  candidate: ElectionCandidate;
  votes: number;
  status: CandidateStatus;
}

const formatVotes = (votes: number) => new Intl.NumberFormat("en-US").format(votes);

/**
 * Every candidate that appears in any round, ordered by their first-round votes.
 * The order stays fixed across rounds so bars grow and shrink in place as the user steps.
 */
function useCandidateOrder(rounds: VoteCountingRound[]): ElectionCandidate[] {
  return useMemo(() => {
    const firstSeenVotes = new Map<CandidateId, { candidate: ElectionCandidate; votes: number }>();
    for (const round of rounds) {
      for (const result of [...round.winners, ...round.candidates]) {
        if (!firstSeenVotes.has(result.candidate.id)) {
          firstSeenVotes.set(result.candidate.id, result);
        }
      }
    }
    return [...firstSeenVotes.values()]
      .sort((a, b) => b.votes - a.votes || a.candidate.name.localeCompare(b.candidate.name))
      .map((it) => it.candidate);
  }, [rounds]);
}

function rowsForRound(round: VoteCountingRound, order: ElectionCandidate[]): ChartRow[] {
  const winners = new Map(round.winners.map((w) => [w.candidate.id, w.votes]));
  const continuing = new Map(round.candidates.map((c) => [c.candidate.id, c.votes]));
  return order.map((candidate) => {
    if (winners.has(candidate.id)) {
      return { candidate, votes: winners.get(candidate.id)!, status: "elected" };
    }
    if (continuing.has(candidate.id)) {
      return { candidate, votes: continuing.get(candidate.id)!, status: "continuing" };
    }
    return { candidate, votes: 0, status: "eliminated" };
  });
}

const barColor: Record<CandidateStatus, string> = {
  elected: "bg-chart-elected",
  continuing: "bg-chart-continuing",
  eliminated: "bg-transparent",
};

/**
 * Horizontal bar chart of each candidate's votes in one counting round, with the quota marked.
 * The scale is shared across all rounds so stepping between rounds shows votes moving.
 */
export const RoundBarChart: React.FC<{ rounds: VoteCountingRound[]; roundIndex: number }> = ({ rounds, roundIndex }) => {
  const order = useCandidateOrder(rounds);
  const round = rounds[roundIndex];
  const rows = rowsForRound(round, order);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const scaleMax = useMemo(() => {
    let max = 1;
    for (const r of rounds) {
      max = Math.max(max, r.quota, r.exhausted, ...r.winners.map((w) => w.votes), ...r.candidates.map((c) => c.votes));
    }
    return max;
  }, [rounds]);

  const pct = (votes: number) => `${Math.min(100, (votes / scaleMax) * 100)}%`;
  const quotaLeft = pct(round.quota);

  const tooltipFor = (row: ChartRow) => {
    if (row.status === "eliminated") return `${row.candidate.name}: eliminated`;
    const ofQuota = round.quota > 0 ? Math.round((row.votes / round.quota) * 100) : 0;
    return `${row.candidate.name}: ${formatVotes(row.votes)} votes (${ofQuota}% of quota)${row.status === "elected" ? ", elected" : ""}`;
  };

  return (
    <figure className="w-full" aria-label={`Votes per candidate in round ${round.roundNumber}`}>
      <figcaption className="text-sm font-semibold mb-1">Votes by candidate, round {round.roundNumber}</figcaption>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant mb-3">
        <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-chart-elected" />Elected</span>
        <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-chart-continuing" />Continuing</span>
        <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-chart-exhausted" />Exhausted</span>
        <span className="flex items-center gap-1"><span className="inline-block w-0.5 h-3 bg-on-surface-variant" />Quota ({formatVotes(round.quota)})</span>
      </div>

      <div className="relative">
        {/* Quota marker spans every row. Offset by the label column (w-24 + gap). */}
        <div className="absolute inset-y-0 left-[6.5rem] right-24 pointer-events-none" aria-hidden>
          <div
            className="absolute inset-y-0 border-l-2 border-dashed border-on-surface-variant transition-[left] duration-500 ease-out"
            style={{ left: quotaLeft }}
          />
        </div>

        <ul className="flex flex-col gap-0.5">
          {rows.map((row) => (
            <li
              key={row.candidate.id}
              tabIndex={0}
              aria-label={tooltipFor(row)}
              className="relative flex items-center gap-2 h-8 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              onMouseEnter={() => setHoveredId(row.candidate.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(row.candidate.id)}
              onBlur={() => setHoveredId(null)}
            >
              <span
                className={`w-24 shrink-0 truncate text-sm text-right ${row.status === "eliminated" ? "text-on-surface-variant/60 line-through" : "text-on-surface"}`}
                title={row.candidate.name}
              >
                {row.candidate.name}
              </span>
              <div className="relative flex-1 h-5 mr-24">
                <div
                  className={`h-5 rounded-r ${barColor[row.status]} transition-[width] duration-500 ease-out ${hoveredId === row.candidate.id ? "opacity-80" : ""}`}
                  style={{ width: pct(row.votes) }}
                />
                <span
                  className="absolute z-[1] top-0 h-5 ml-1 px-0.5 bg-surface text-xs text-on-surface-variant whitespace-nowrap flex items-center gap-0.5 transition-[left] duration-500 ease-out"
                  style={{ left: pct(row.votes) }}
                >
                  {row.status === "eliminated" ? (
                    <span className="text-on-surface-variant/60">Eliminated</span>
                  ) : (
                    <>
                      {formatVotes(row.votes)}
                      {row.status === "elected" ? <><Check className="w-3 h-3" aria-hidden /> Elected</> : null}
                    </>
                  )}
                </span>
              </div>

              {hoveredId === row.candidate.id ? (
                <div className="absolute z-10 left-[6.5rem] right-0 bottom-full -mb-1 flex pointer-events-none">
                  <div role="tooltip" className="px-2 py-1 rounded bg-inverse-surface text-inverse-on-surface text-xs shadow">
                    {tooltipFor(row)}
                  </div>
                </div>
              ) : null}
            </li>
          ))}

          <li className="flex items-center gap-2 h-8 mt-1 pt-1 border-t border-outline-variant" aria-label={`Exhausted: ${formatVotes(round.exhausted)} votes`}>
            <span className="w-24 shrink-0 text-sm text-right text-on-surface-variant italic">Exhausted</span>
            <div className="relative flex-1 h-5 mr-24">
              <div className="h-5 rounded-r bg-chart-exhausted transition-[width] duration-500 ease-out" style={{ width: pct(round.exhausted) }} />
              <span
                className="absolute z-[1] top-0 h-5 ml-1 px-0.5 bg-surface text-xs text-on-surface-variant flex items-center transition-[left] duration-500 ease-out"
                style={{ left: pct(round.exhausted) }}
              >
                {formatVotes(round.exhausted)}
              </span>
            </div>
          </li>
        </ul>
      </div>
    </figure>
  );
};

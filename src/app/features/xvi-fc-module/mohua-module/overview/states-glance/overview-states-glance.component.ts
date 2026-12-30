import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import {
  ClaimLettersStateRow,
  formatOrdinal,
  formatRupeesInCrore,
} from '../../claims-submission/claims-submission.models';
import { rememberPlace } from '../../../shared/back-navigation/back-navigation.service';
import { RevealDirective } from '../../state-detail/state-detail.directives';
import { StateRow, StateStatus, formatCrore } from '../overview.models';

export type StateFilter = StateStatus;
type View = 'track' | 'list';
type Tone = 'orange' | 'teal' | 'grey' | 'red' | 'good';

interface Lane {
  label: string;
  tone: Tone;
}

interface Placed {
  x: number;
  y: number;
  r: number;
}

interface Bubble {
  row: StateRow;
  x: number;
  y: number;
  r: number;
  dx: number;
  delay: number;
  stage: number;
}

const LANES: Lane[] = [
  { label: 'Not started', tone: 'grey' },
  { label: 'In progress', tone: 'teal' },
  { label: 'Under MoHUA review', tone: 'orange' },
];

const STATUS_STAGE: Record<StateStatus, number> = { notStarted: 0, progress: 1, review: 2 };
const STATUS_TONE: Record<StateStatus, Tone> = { review: 'orange', progress: 'teal', notStarted: 'grey' };
const STATUS_LABEL: Record<StateStatus, string> = {
  review: 'Under Review by MoHUA',
  progress: 'In Progress',
  notStarted: 'Not Started',
};

const TRACK_HEIGHT = 372;
const LANE_BOTTOM = 328;
const LANE_TOP = 52;
export const ROW_HEIGHT = 32;
const GROUP_HEIGHT = 34;
/** List view bands, in display order. */
const LIST_GROUPS: { status: StateStatus; label: string }[] = [
  { status: 'review', label: 'Under MoHUA review' },
  { status: 'progress', label: 'In progress' },
  { status: 'notStarted', label: 'Not started' },
];

/** Spiral-packs circles (largest first) inside one lane, so none overlap. */
function packCircles(
  items: { code: string; r: number }[],
  centre: { x: number; y: number },
  bounds: { x0: number; x1: number; y0: number; y1: number },
): Map<string, Placed> {
  const placed: { code: string; x: number; y: number; r: number }[] = [];
  for (const item of [...items].sort((a, b) => b.r - a.r)) {
    let spot: { x: number; y: number } | null = null;
    for (let k = 0; k < 6000 && !spot; k++) {
      const angle = k * 0.5;
      const dist = k * 0.3;
      const x = centre.x + dist * Math.cos(angle);
      const y = centre.y + dist * Math.sin(angle);
      if (x - item.r < bounds.x0 || x + item.r > bounds.x1 || y - item.r < bounds.y0 || y + item.r > bounds.y1)
        continue;
      const clear = placed.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= (p.r + item.r + 4) ** 2);
      if (clear) spot = { x, y };
    }
    placed.push({ code: item.code, r: item.r, ...(spot ?? centre) });
  }
  return new Map(placed.map((p) => [p.code, { x: p.x, y: p.y, r: p.r }]));
}

interface GlancePlace {
  view: View;
  search: string;
}

/** "States at a glance": stage lanes with bubbles sized by allocation, a stage-grouped list, and a report card. */
@Component({
  selector: 'app-ov-states-glance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RevealDirective,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './overview-states-glance.component.html',
  styleUrl: './overview-states-glance.component.scss',
})
export class OverviewStatesGlanceComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly rows = input.required<StateRow[]>();
  /** Each State's claim letters; null shows "Coming soon" in the claim spots. */
  readonly claims = input<ClaimLettersStateRow[] | null>(null);
  private readonly claimsByState = computed(() => new Map((this.claims() ?? []).map((c) => [c.stateId, c])));
  /** Stage filter, shared with the briefing band's status buttons. */
  readonly filter = model<StateFilter | null>(null);

  /** The view and search as the user left them, when they come back. */
  private readonly place: GlancePlace | null = rememberPlace<GlancePlace>('states-glance', {
    save: () => ({ view: this.view(), search: this.search() }),
  });
  readonly view = signal<View>(this.place?.view ?? 'track');
  /** The State picked; two-way, so the Overview's Claim eligibility section can pick one too. */
  readonly selectedCode = model<string | null>(null);
  readonly search = signal(this.place?.search ?? '');
  readonly trackWidth = signal(0);

  private readonly viewBox = viewChild<ElementRef<HTMLElement>>('viewBox');

  readonly lanes = LANES;
  readonly formatCrore = formatCrore;
  readonly trackHeight = TRACK_HEIGHT;
  readonly views: { key: View; label: string }[] = [
    { key: 'track', label: 'State progress' },
    { key: 'list', label: 'Claims & ULB progress' },
  ];

  private layoutCache = new Map<string, Map<string, Placed>>();

  constructor() {
    // A stage picked from the briefing band is a track-view filter, so bring that view up. On coming back, the filter
    // was picked earlier: the view stays as it was left.
    let picked = !this.place;
    effect(() => {
      if (this.filter() && picked) this.view.set('track');
      picked = true;
    });

    // Track the width of the view area; bubble positions are packed against it.
    effect((onCleanup) => {
      const el = this.viewBox()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      let frame = 0;
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => this.trackWidth.set(Math.round(el.clientWidth)));
      });
      observer.observe(el);
      this.trackWidth.set(Math.round(el.clientWidth));
      onCleanup(() => {
        cancelAnimationFrame(frame);
        observer.disconnect();
      });
    });
    this.destroyRef.onDestroy(() => this.layoutCache.clear());
  }

  // ── Selection ──────────────────────────────────────────────────────────────
  readonly selected = computed<StateRow | null>(() => {
    const rows = this.rows();
    return (
      rows.find((r) => r.code === this.selectedCode()) ??
      this.firstUnderReview(rows) ??
      rows.find((r) => r.status === 'progress') ??
      rows[0] ??
      null
    );
  });

  /** Default selection: the under-review state that got there first (rows without a date sort last); callers fall back to an in-progress state. */
  private firstUnderReview(rows: StateRow[]): StateRow | undefined {
    const since = (row: StateRow) => (row.underReviewSince ? Date.parse(row.underReviewSince) : Infinity);
    return rows.filter((r) => r.status === 'review').sort((a, b) => since(a) - since(b))[0];
  }

  inFilter(row: StateRow): boolean {
    const filter = this.filter();
    return !filter || row.status === filter;
  }

  matches(row: StateRow): boolean {
    return this.inFilter(row) && row.name.toLowerCase().includes(this.search().trim().toLowerCase());
  }

  // ── Track view ─────────────────────────────────────────────────────────────
  stageOf(row: StateRow): number {
    return STATUS_STAGE[row.status];
  }

  toneOf(row: StateRow): Tone {
    return STATUS_TONE[row.status];
  }

  stageLabel(row: StateRow): string {
    return LANES[this.stageOf(row)]?.label ?? STATUS_LABEL[row.status];
  }

  private radius(row: StateRow): number {
    const max = Math.max(...this.rows().map((r) => r.allocation), 1);
    // Never smaller than a bubble that can hold its two-letter code.
    return 10 + 14 * Math.sqrt(row.allocation / max);
  }

  readonly laneCounts = computed(() => {
    const counts = LANES.map(() => 0);
    for (const row of this.rows()) counts[this.stageOf(row)]++;
    return counts;
  });

  readonly laneStages = LANES.map((_, stage) => stage);

  readonly laneWidth = computed(() => this.trackWidth() / Math.max(this.laneStages.length, 1));

  /** Left-to-right position of a stage's lane among the visible lanes. */
  lanePosition(stage: number): number {
    return this.laneStages.indexOf(stage);
  }

  readonly bubbles = computed<Bubble[]>(() => {
    const width = this.trackWidth();
    if (!width) return [];
    const stages = this.laneStages;
    const laneW = width / Math.max(stages.length, 1);
    const rows = this.rows();

    const cacheKey = `${width}-${rows.length}-${stages.join('')}`;
    let layout = this.layoutCache.get(cacheKey);
    if (!layout) {
      layout = new Map<string, Placed>();
      stages.forEach((stage, pos) => {
        const items = rows.filter((r) => this.stageOf(r) === stage).map((r) => ({ code: r.code, r: this.radius(r) }));
        const packed = packCircles(
          items,
          { x: laneW * pos + laneW / 2, y: 190 },
          { x0: laneW * pos + 8, x1: laneW * (pos + 1) - 8, y0: LANE_TOP, y1: LANE_BOTTOM },
        );
        packed.forEach((p, code) => layout!.set(code, p));
      });
      this.layoutCache.set(cacheKey, layout);
    }

    return rows.map((row, i) => {
      const p = layout!.get(row.code)!;
      const stage = this.stageOf(row);
      const pos = this.lanePosition(stage);
      return { row, x: p.x, y: p.y, r: p.r, stage, dx: laneW * pos + laneW / 2 - p.x, delay: pos * 70 + (i % 6) * 18 };
    });
  });

  /** Text of a bubble's tooltip (shown with matTooltip). */
  tooltipText(row: StateRow): string {
    return `${row.name} · ${this.stageLabel(row)} · ${formatCrore(row.allocation)}`;
  }

  // ── Ranked list ────────────────────────────────────────────────────────────
  /** Fixed order: largest annual allocation first (the list is not user-sortable). */
  readonly ranking = computed(() => {
    const sorted = [...this.rows()].sort((a, b) => b.allocation - a.allocation);
    return new Map(sorted.map((r, i) => [r.code, i]));
  });

  /** The list shows only the states that match the search / stage filter. (The track view keeps every bubble
   *  and dims the non-matching ones instead.) */
  readonly listRows = computed(() => this.rows().filter((r) => this.matches(r)));

  /** List view: matching rows grouped under a band per stage, ranked within each group. */
  readonly listLayout = computed(() => {
    const ranking = this.ranking();
    const rows = this.listRows();
    const tops = new Map<string, number>();
    const numbers = new Map<string, number>();
    const heads: { label: string; count: number; top: number }[] = [];
    let y = 0;
    for (const { status, label } of LIST_GROUPS) {
      const group = rows
        .filter((r) => r.status === status)
        .sort((a, b) => (ranking.get(a.code) ?? 0) - (ranking.get(b.code) ?? 0));
      if (!group.length) continue;
      heads.push({ label, count: group.length, top: y });
      y += GROUP_HEIGHT;
      for (const row of group) {
        tops.set(row.code, y);
        numbers.set(row.code, numbers.size + 1);
        y += ROW_HEIGHT;
      }
    }
    return { tops, numbers, heads, height: y };
  });

  progressPercent(row: StateRow): number {
    return row.ulbsDone !== null && row.ulbsTotal ? Math.round((row.ulbsDone / row.ulbsTotal) * 100) : 0;
  }

  // ── Handlers ───────────────────────────────────────────────────────────────
  select(code: string): void {
    this.selectedCode.set(code);
  }

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  onView(view: View): void {
    this.view.set(view);
  }

  subtitle(): string {
    return this.view() === 'track'
      ? 'Where each state stands on its own conditions. Bubble size shows the annual allocation. Click a state to preview it, then open View State to explore more.'
      : 'View state-wise progress across grant stages and ULBs. Sort by column or select a state to view its details.';
  }

  /** "2nd claim · ₹432 cr claimed in all" (the amount is the State's total, not the latest letter's), "No claim
   *  yet", or "Coming soon" while the claim figures are not loaded. */
  claimText(row: StateRow, short = false): string {
    if (!this.claims()) return 'Coming soon';
    const claim = this.claimsByState().get(row.stateId);
    if (!claim?.claimLetterCount) return 'No claim yet';
    const number = claim.latestClaimNumber ?? claim.claimLetterCount;
    // The list's narrow column takes the short form; its tooltip and the side panel say "in all".
    return `${formatOrdinal(number)} claim · ${formatRupeesInCrore(claim.amountClaimed)} claimed${short ? '' : ' in all'}`;
  }

  /**
   * The list's count chips for a State's letters: submitted (every letter received) always, then approved (5, 7),
   * under review (15, with the Section Officer) and returned (16, 6) only when there are any. Empty while the claim
   * figures are not loaded or the State has no letter (the cell then shows `claimText`). Counted from the letters the
   * Claims & Submissions API already sends, so no extra request.
   */
  claimChips(row: StateRow): { label: string; tone: 'all' | 'good' | 'review' | 'bad' }[] {
    const letters = this.claimsByState().get(row.stateId)?.claimLetters ?? [];
    if (!letters.length) return [];
    const count = (statuses: number[]) => letters.filter((l) => statuses.includes(l.status)).length;
    const chips: { label: string; tone: 'all' | 'good' | 'review' | 'bad' }[] = [
      { label: `${letters.length} submitted`, tone: 'all' },
    ];
    const approved = count([5, 7]);
    const review = count([15]);
    const returned = count([16, 6]);
    if (approved) chips.push({ label: `${approved} approved`, tone: 'good' });
    if (review) chips.push({ label: `${review} under review`, tone: 'review' });
    if (returned) chips.push({ label: `${returned} returned`, tone: 'bad' });
    return chips;
  }

  /** The row link's accessible name: the State plus its claim counts, which a narrow column may clip from view. */
  rowLabel(row: StateRow): string {
    const chips = this.claimChips(row);
    return chips.length ? `View ${row.name}: ${this.claimChipsTitle(row, chips)}` : `View ${row.name}`;
  }

  /** The chips cell's tooltip: the claim summary plus every chip, since a narrow column clips the last chips. */
  claimChipsTitle(row: StateRow, chips: { label: string }[]): string {
    return `${this.claimText(row)} (${chips.map((c) => c.label).join(', ')})`;
  }
}

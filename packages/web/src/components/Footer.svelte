<script lang="ts">
  import Dash from "./Dash.svelte";
  import { money } from "../lib/format";
  import { featureOn } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let incomeOn = $derived(featureOn(s, "income"));
  let cashOn = $derived(featureOn(s, "cash"));
  let spent = $derived(s.expenses.reduce((sum, expense) => sum + expense.amount, 0));
  let incomeTotal = $derived(s.incomes.reduce((sum, income) => sum + income.amount, 0));
</script>

<Dash double />
<div class="foot">
  {#if incomeOn}
    <p class="line"><span>Income / Spent</span><span>{money(incomeTotal)} / {money(spent)}</span></p>
    <p class="line"><span>Saved</span><span>{money(incomeTotal - spent)}</span></p>
  {:else}
    <p class="line"><span>Spent</span><span>{money(spent)}</span></p>
  {/if}
  {#if cashOn}
    <p class="line total"><span>Closing</span><span>{money(s.closing)}</span></p>
  {/if}
</div>

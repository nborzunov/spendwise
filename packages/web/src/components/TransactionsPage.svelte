<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import TxLine from "./TxLine.svelte";
  import { monthLedgerRows } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let rows = $derived(monthLedgerRows(store.snapshot));
</script>

<Nav {store} active="transactions" />
<MonthHead {store} title="TRANSACTIONS" />
<Dash />

{#if rows.length === 0}
  <div class="empty">
    <p>No Transactions.</p>
    <Cmd label="Add" onclick={() => store.openAdd()} />
  </div>
{:else}
  {#each rows as row (row.kind + ":" + row.id)}
    <TxLine {store} {row} />
  {/each}
{/if}

<Footer {store} />

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}

<script lang="ts">
  import { money } from "../lib/format";
  import type { TxRow } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store, row }: { store: TicketStore; row: TxRow } = $props();

  let recurrent = $derived(row.id.startsWith("recurrent:"));
</script>

{#if recurrent}
  <p class="sku">
    <span>{row.date.slice(8)}</span><span>{row.description}</span><span class="muted"
      >{row.mark}</span
    ><span>{money(row.amount)}</span>
  </p>
{:else}
  <button
    type="button"
    class="sku row"
    onclick={() => store.openEdit({ kind: row.kind, id: row.id })}
  >
    <span>{row.date.slice(8)}</span><span>{row.description}</span><span class="muted"
      >{row.mark}</span
    ><span>{money(row.amount)}</span>
  </button>
{/if}

<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import { formatMonth, monthInTimezone, sameMonth } from "../lib/format";
  import type { TicketStore } from "../lib/store.svelte";

  let { store, title }: { store: TicketStore; title?: string } = $props();

  let current = $derived(
    sameMonth(store.month, monthInTimezone(new Date(), store.user.timezone)),
  );
</script>

<p class="brand">{title ?? (current ? "THIS MONTH" : "MONTH")}</p>
<h1>{formatMonth(store.month)}</h1>
<p class="month-nav">
  <Cmd label="<" ariaLabel="previous Month" onclick={() => store.shiftMonth(-1)} />
  <Cmd label=">" ariaLabel="next Month" onclick={() => store.shiftMonth(1)} />
</p>

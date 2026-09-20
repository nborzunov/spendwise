<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import type { TicketStore } from "../lib/store.svelte";
  import type { Page } from "../lib/ledger";

  let { store, active }: { store: TicketStore; active: Page } = $props();
</script>

<p class="nav">
  <Cmd label="Month" current={active === "month"} onclick={() => store.go("month")} />
  <Cmd
    label="Transactions"
    current={active === "transactions"}
    onclick={() => store.go("transactions")}
  />
  <Cmd label="Settings" current={active === "settings"} onclick={() => store.go("settings")} />
  <Cmd label="Add" onclick={() => store.openAdd()} />
</p>

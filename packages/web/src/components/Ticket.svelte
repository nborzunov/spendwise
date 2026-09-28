<script lang="ts">
  import MonthPage from "./MonthPage.svelte";
  import TransactionsPage from "./TransactionsPage.svelte";
  import CategoryPage from "./CategoryPage.svelte";
  import SettingsPage from "./SettingsPage.svelte";
  import VersionPage from "./VersionPage.svelte";
  import TicketEnd from "./TicketEnd.svelte";
  import AddOverlay from "./overlays/AddOverlay.svelte";
  import EditOverlay from "./overlays/EditOverlay.svelte";
  import OpeningOverlay from "./overlays/OpeningOverlay.svelte";
  import RecurrentOverlay from "./overlays/RecurrentOverlay.svelte";
  import NewCategoryOverlay from "./overlays/NewCategoryOverlay.svelte";
  import EditCategoryOverlay from "./overlays/EditCategoryOverlay.svelte";
  import ArchivedOverlay from "./overlays/ArchivedOverlay.svelte";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let article: HTMLElement | undefined = $state();

  $effect(() => {
    if (store.overlay && article) {
      const focus = article.querySelector("input");
      (focus instanceof HTMLElement ? focus : article).focus();
    }
  });

  function onkeydown(event: KeyboardEvent): void {
    if (store.overlay && event.key === "Escape") {
      store.closeOverlay();
    }
  }
</script>

<div class="thermal-page">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <article
    class="thermal"
    bind:this={article}
    role={store.overlay ? "dialog" : undefined}
    aria-modal={store.overlay ? "true" : undefined}
    tabindex={store.overlay ? -1 : undefined}
    {onkeydown}
  >
    {#if store.overlay === "add"}
      <AddOverlay {store} />
    {:else if store.overlay === "edit"}
      <EditOverlay {store} />
    {:else if store.overlay === "edit-category"}
      <EditCategoryOverlay {store} />
    {:else if store.overlay === "opening"}
      <OpeningOverlay {store} />
    {:else if store.overlay === "recurrent"}
      <RecurrentOverlay {store} />
    {:else if store.overlay === "new-investment-cat"}
      <NewCategoryOverlay {store} kind="investment" />
    {:else if store.overlay === "new-expense-cat"}
      <NewCategoryOverlay {store} kind="expense" />
    {:else if store.overlay === "archived"}
      <ArchivedOverlay {store} />
    {:else if store.page === "transactions"}
      <TransactionsPage {store} />
    {:else if store.page === "settings"}
      <SettingsPage {store} />
    {:else if store.page === "version"}
      <VersionPage {store} />
    {:else if store.page === "category"}
      <CategoryPage {store} />
    {:else}
      <MonthPage {store} />
    {/if}
    <TicketEnd />
  </article>
</div>

import { expect, test } from "@playwright/test";
import { joinGame, launchGame, newPage, signUpHost } from "./helpers.ts";

test("un nuage de mots regroupe les réponses, et l'animateur peut en masquer une", async ({ browser }) => {
  const host = await newPage(browser);
  await signUpHost(host);

  await test.step("l'animateur crée un quiz d'un seul nuage de mots", async () => {
    await host.getByRole("link", { name: "Nouveau quiz" }).click();
    await host.getByLabel("Titre").fill("Impressions");
    await host.getByRole("button", { name: "Ajouter un nuage de mots" }).click();
    await host.getByRole("group", { name: "Question 1" }).getByRole("button", { name: "Supprimer la question" }).click();
    await host.getByRole("group", { name: "Question 1 (nuage de mots)" }).getByLabel("Énoncé").fill("Un mot pour décrire l'espace ?");
    await host.getByRole("button", { name: "Enregistrer" }).click();
  });

  const pin = await launchGame(host);
  const [alice, bob, chloe] = await Promise.all(["Alice", "Bob", "Chloé"].map((nickname) => joinGame(browser, pin, nickname)));
  if (!alice || !bob || !chloe) throw new Error("Il manque un joueur");

  await test.step("les mots identiques, à la casse près, se regroupent", async () => {
    await host.getByRole("button", { name: "Lancer la partie" }).click();
    for (const [player, word] of [
      [alice, "Immense"],
      [bob, "  immense"],
      [chloe, "Froid"],
    ] as const) {
      await player.getByLabel("Ta réponse").fill(word);
      await player.getByRole("button", { name: "Envoyer" }).click();
    }
    await expect(alice.getByText("Merci pour ta réponse !")).toBeVisible();
    await expect(host.getByRole("button", { name: /^Masquer/ })).toHaveCount(2);
  });

  await test.step("l'animateur masque un mot de l'écran projeté", async () => {
    await host.getByRole("button", { name: "Masquer « froid »" }).click();
    await expect(host.getByRole("button", { name: /^Masquer/ })).toHaveText(["immense"]);
  });

  await test.step("les statistiques listent les mots", async () => {
    await host.getByRole("button", { name: "Classement" }).click();
    await host.getByRole("button", { name: "Suivant" }).click();
    await host.getByRole("link", { name: "Voir les statistiques" }).click();
    await expect(host.getByText("Nuage de mots : 3 réponses")).toBeVisible();
    await expect(host.getByRole("listitem").filter({ hasText: "immense" })).toContainText("2");
  });
});

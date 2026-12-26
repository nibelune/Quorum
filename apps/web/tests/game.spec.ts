import { expect, test } from "@playwright/test";
import { answer, createQuiz, joinGame, launchGame, newPage, signUpHost } from "./helpers.ts";

test("un animateur et trois joueurs jouent une partie complète", async ({ browser }) => {
  const host = await newPage(browser);
  await signUpHost(host);
  await createQuiz(host);
  const { pin, remote, openStats } = await launchGame(browser, host);

  const [alice, bob, chloe] = await test.step("trois joueurs rejoignent avec le PIN", () =>
    Promise.all(["Alice", "Bob", "Chloé"].map((nickname) => joinGame(browser, pin, nickname))),
  );
  if (!alice || !bob || !chloe) throw new Error("Il manque un joueur");
  await expect(remote.getByRole("heading", { name: "3 joueurs" })).toBeVisible();

  await test.step("question 1 : Alice et Bob trouvent, Chloé se trompe", async () => {
    await remote.getByRole("button", { name: "Lancer la partie" }).click();
    await expect(host.getByRole("img", { name: "Illustration de la question" })).toBeVisible();
    await expect(remote.getByText("0 / 3 réponses")).toBeVisible();
    // L'écran public ne montre que le jeu : rien n'y est cliquable.
    await expect(host.getByRole("button")).toHaveCount(0);
    await answer([
      [alice, "Canberra"],
      [bob, "Canberra"],
      [chloe, "Sydney"],
    ]);
    await expect(alice.getByText("Bonne réponse !")).toBeVisible();
    await expect(chloe.getByText("Raté…")).toBeVisible();
    await remote.getByRole("button", { name: "Classement" }).click();
    await expect(chloe.getByText("Tu es 3e")).toBeVisible();
  });

  await test.step("question 2 : seule Alice trouve", async () => {
    await remote.getByRole("button", { name: "Suivant" }).click();
    await answer([
      [alice, "Faux"],
      [bob, "Vrai"],
      [chloe, "Vrai"],
    ]);
    await expect(bob.getByText("Raté…")).toBeVisible();
    await remote.getByRole("button", { name: "Classement" }).click();
    await remote.getByRole("button", { name: "Suivant" }).click();
  });

  await test.step("le podium s'affiche partout", async () => {
    await expect(host.getByRole("heading", { name: "Podium" })).toBeVisible();
    await expect(host.getByRole("listitem")).toHaveText([/Alice/, /Bob/, /Chloé/]);
    await expect(chloe.getByRole("heading", { name: "Podium" })).toBeVisible();
    await expect(remote.getByRole("link", { name: "Retour au tableau de bord" })).toBeVisible();
  });

  await test.step("une fois la partie finie, les joueurs peuvent en rejoindre une autre", async () => {
    await chloe.reload();
    await expect(chloe.getByRole("heading", { name: "Rejoindre une partie" })).toBeVisible();
    await alice.getByRole("button", { name: "Rejoindre une autre partie" }).click();
    await expect(alice.getByRole("heading", { name: "Rejoindre une partie" })).toBeVisible();
  });

  await test.step("l'animateur consulte les statistiques de la partie", async () => {
    await openStats();
    await expect(host.getByRole("heading", { name: "Géographie" })).toBeVisible();
    await expect(host.getByRole("row")).toHaveText([/Rang/, /Alice/, /Bob/, /Chloé/]);
    await expect(host.getByText("Bonnes réponses : 2 / 3")).toBeVisible();
    await expect(host.getByText("Bonnes réponses : 1 / 3")).toBeVisible();
    await host.getByRole("link", { name: "Toutes mes parties" }).click();
    await expect(host.getByRole("link", { name: /Géographie/ })).toBeVisible();
  });
});

import { expect, test } from "@playwright/test";
import { createQuiz, joinGame, launchGame, newPage, signUpHost } from "./helpers.ts";

test("un joueur rejoint une autre partie par son lien, puis la quitte", async ({ browser }) => {
  const host = await newPage(browser);
  await signUpHost(host);
  await createQuiz(host);
  const { pin: firstPin } = await launchGame(browser, host);
  const player = await joinGame(browser, firstPin, "Alice");

  const remote = await test.step("l'animateur relance le quiz : le lien de la nouvelle partie remplace la session de l'ancienne", async () => {
    await host.goto("/dashboard");
    const { pin, remote } = await launchGame(browser, host);
    await player.goto(`/play?pin=${pin}`);
    await expect(player.getByLabel("Code de la partie")).toHaveValue(pin);
    await player.getByLabel("Pseudo").fill("Alice");
    await player.getByRole("button", { name: "Rejoindre" }).click();
    await expect(remote.getByRole("heading", { name: "1 joueur" })).toBeVisible();
    return remote;
  });

  await test.step("Alice quitte la partie : l'animateur ne la voit plus", async () => {
    await player.getByRole("button", { name: "Quitter la partie" }).click();
    await player.getByRole("button", { name: "Quitter", exact: true }).click();
    await expect(player.getByRole("heading", { name: "Rejoindre une partie" })).toBeVisible();
    await expect(remote.getByRole("heading", { name: "0 joueur" })).toBeVisible();
  });
});

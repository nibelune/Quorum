import { expect, test } from "@playwright/test";
import { joinGame, launchGame, newPage, signUpHost } from "./helpers.ts";

test("l'énoncé et les réponses les plus longs tiennent sur l'écran public", async ({ browser }) => {
  const host = await newPage(browser);
  await signUpHost(host);
  await host.getByRole("link", { name: "Nouveau quiz" }).click();
  await host.getByLabel("Titre").fill("Textes longs");
  const question = host.getByRole("group", { name: "Question 1" });
  await question.getByLabel("Énoncé").fill("Un énoncé long. ".repeat(19).slice(0, 299));
  for (const index of [1, 2, 3, 4]) {
    await question.getByLabel(`Choix ${String(index)}`, { exact: true }).fill(`${String(index)} ${"réponse longue ".repeat(8)}`.slice(0, 119));
  }
  await host.getByRole("button", { name: "Enregistrer" }).click();

  const { pin, remote } = await launchGame(browser, host);
  await joinGame(browser, pin, "Alice");
  await remote.getByRole("button", { name: "Lancer la partie" }).click();
  await expect(host.getByRole("listitem")).toHaveCount(4);
  await expect(host.getByRole("heading")).toBeInViewport({ ratio: 1 });
  for (const choice of await host.getByRole("listitem").all()) await expect(choice).toBeInViewport({ ratio: 1 });
});

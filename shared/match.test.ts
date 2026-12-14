// Run: cd api && npm test   (node --test with type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMatch, normalize } from "./match.ts";

test("accepts lenient matches", () => {
  const yes: [string, string][] = [
    ["beatles", "The Beatles"],
    ["wham", "Wham!"],
    ["Rudolph", "Rudolf"],
    ["last christmas", "Last Christmas - Remastered"],
    ["Last Christmas", "Last Christmas (Pudding Mix)"],
    ["maria carey", "Mariah Carey"],
    ["acdc", "AC/DC"],
    ["simon and garfunkel", "Simon & Garfunkel"],
    ["Kare", "Kåre"],
    ["Beyonce", "Beyoncé"],
    ["Feliz Navidad", "Feliz Navidad feat. Someone"],
    ["  ALL I WANT FOR CHRISTMAS IS YOU ", "All I Want for Christmas Is You"],
  ];
  for (const [g, c] of yes) assert.ok(isMatch(g, c), `${g} ≈ ${c}`);
});

test("rejects wrong answers", () => {
  const no: [string, string][] = [
    ["Queen", "ABBA"],
    ["", "ABBA"],
    ["   ", "Wham!"],
    ["Last Night", "Last Christmas"],
    ["Elvis", "Eminem"],
    ["ab", "abba"],
  ];
  for (const [g, c] of no) assert.ok(!isMatch(g, c), `${g} ≠ ${c}`);
});

test("aliases count as correct", () => {
  assert.ok(isMatch("Nissen", "Julenissen", ["nissen", "santa"]));
  assert.ok(isMatch("Santa", "Julenissen", ["nissen", "santa"]));
});

test("normalize handles Norwegian letters", () => {
  assert.equal(normalize("Ærlig Øl på Åsen!"), "aerlig ol pa asen");
});

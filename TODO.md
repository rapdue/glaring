# TODO

- [ ] Resume bei agy prüfen (braucht die Glaring-Hooks in agy)
- [ ] OpenCode-Hooks: per Plugin in `~/.config/opencode/plugins/`, damit Status und Resume beim Restart gehen.
      Zuerst mit einem Test-Plugin aufzeichnen, welche Events und Session-ID 2.6.7 wirklich meldet.
- [ ] Codex kürzt die Zeitlimits von `SessionEnd` und `Interrupt` auf 3 s (beheben heißt neu trusten)
- [ ] Passkeys: ML-DSA wieder anbieten, sobald Proton Pass 1.47.0 verteilt ist (vorher legt die
      Erweiterung ML-DSA-Passkeys an, mit denen sie sich nicht anmelden kann: `AuthenticatorError(38)`,
      https://github.com/ProtonMail/WebClients/issues/565). Dazu `supportedAlgorithmIDs` in `auth.js`
      und den Test in `test/auth.test.js` anpassen und Anmelden mit Proton testen.
- [ ] Nur bei Bedarf: WebGL-Renderer, seltener pollen

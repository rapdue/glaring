// Variables set for Hearth, as Glaring was called before 2.0, count where the new one is not set.
for (const [key, value] of Object.entries(process.env)) {
  if (key.startsWith('HEARTH_')) process.env['GLARING_' + key.slice(7)] ??= value;
}

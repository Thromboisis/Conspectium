import type { WikiPage } from '../types/wiki';

export function buildStarterPages(ownerId: string): Omit<WikiPage, 'createdAt' | 'updatedAt'>[] {
  const nowOrder = [0, 1, 2, 3];

  const masterIndexHtml = `
<p>Welcome to the <strong>Aethelgard Worldbuilding Codex</strong>—a living compendium of the Sundered Meridian, its rival factions, charted biomes, and arcane mechanics.</p>
<div data-callout="true">
  <p><strong>Author Tip:</strong> Type <code>/</code> on any empty line to insert headings, callout boxes, dividers, or tables. Type <code>[[</code> anywhere to link another wiki page and automatically build backlinks.</p>
</div>
<h2>Core Compendium Pillars</h2>
<ul>
  <li>Review the balance of power in <span data-wiki-link="true" data-page-id="page-major-factions">Major Factions of the Meridian</span> and inspect the royal-blue table controls by clicking inside any table cell.</li>
  <li>Explore charter archives for the <span data-wiki-link="true" data-page-id="page-cobalt-quill">Order of the Cobalt Quill</span>.</li>
  <li>Trace maritime trade routes across <span data-wiki-link="true" data-page-id="page-glass-archipelago">The Glass Archipelago</span>.</li>
  <li>Verify spellcasting limits in <span data-wiki-link="true" data-page-id="page-aether-resonance">Aether Resonance &amp; Leylines</span>.</li>
</ul>
<h2>Timeline of the Current Age</h2>
<p>Sixty-four winters after the <em>Shattering of the Crown Spire</em>, sea-borne guilds hold greater leverage than highland monarchs. Every treaty is anchored by resonant beacons maintained along the Meridian coast.</p>
`.trim();

  const guildsFolderHtml = `
<p>Organized guilds, secret conclaves, and chartered syndicates that govern trade, scholarship, and defense across the Sundered Meridian.</p>
<ul>
  <li><span data-wiki-link="true" data-page-id="page-major-factions">Major Factions of the Meridian</span> — Master comparison ledger of the four primary powers.</li>
  <li><span data-wiki-link="true" data-page-id="page-cobalt-quill">Order of the Cobalt Quill</span> — Archival cartographers and treaty arbitrators.</li>
</ul>
`.trim();

  const majorFactionsHtml = `
<p>Following the dissolution of the High Crown, political authority across the Meridian fragmented into four chartered powers. Their uneasy truce is audited annually by the <span data-wiki-link="true" data-page-id="page-cobalt-quill">Order of the Cobalt Quill</span> and relies heavily on leyline stability documented in <span data-wiki-link="true" data-page-id="page-aether-resonance">Aether Resonance &amp; Leylines</span>.</p>
<h2>Faction Power Ledger</h2>
<table>
  <tbody>
    <tr>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Faction</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Seat of Power</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Core Mandate</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Standing Strength</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Diplomatic Posture</p></th>
    </tr>
    <tr>
      <td><p><strong>Order of the Cobalt Quill</strong></p></td>
      <td><p>Spire of Vaelen</p></td>
      <td><p>Treaty law, star-charts, historical preservation</p></td>
      <td><p>1,400 sworn archivists</p></td>
      <td><p>Neutral Arbiter</p></td>
    </tr>
    <tr>
      <td><p><strong>Gilded Lantern Syndicate</strong></p></td>
      <td><p>Port Caldris</p></td>
      <td><p>Maritime banking, glass-hull shipping, customs</p></td>
      <td><p>84 merchant galleons</p></td>
      <td><p>Expansionist</p></td>
    </tr>
    <tr>
      <td><p><strong>Tidewarden Compact</strong></p></td>
      <td><p>Reef Bastion</p></td>
      <td><p>Beacon upkeep, storm-piloting, anti-piracy</p></td>
      <td><p>3,200 coastal wardens</p></td>
      <td><p>Defensive</p></td>
    </tr>
    <tr>
      <td><p><strong>Emberwright Conclave</strong></p></td>
      <td><p>Cinderhold Forge</p></td>
      <td><p>Resonant metallurgy, kiln-cores, siegecraft</p></td>
      <td><p>920 master artificers</p></td>
      <td><p>Isolationist</p></td>
    </tr>
  </tbody>
</table>
<div data-callout="true">
  <p><strong>Diplomatic Flashpoint:</strong> The Gilded Lantern Syndicate has quietly petitioned to lease drydocks inside <span data-wiki-link="true" data-page-id="page-glass-archipelago">The Glass Archipelago</span>, threatening the Tidewarden Compact's monopoly on storm-lantern navigation.</p>
</div>
`.trim();

  const cobaltQuillHtml = `
<p>Founded three centuries before the Shattering, the <strong>Order of the Cobalt Quill</strong> maintains the impartial treaty vaults of the Spire of Vaelen. No guild charter is considered legally binding unless sealed in cobalt-dyed wax by two Senior Scribes.</p>
<h2>Archival Ranks</h2>
<ul>
  <li><strong>Novice Copyist:</strong> Transcribes regional manifests and verifies cross-references in the <span data-wiki-link="true" data-page-id="col-master-lore">Master Lore Index</span>.</li>
  <li><strong>Field Cartographer:</strong> Surveys shifting sea-lanes in <span data-wiki-link="true" data-page-id="page-glass-archipelago">The Glass Archipelago</span>.</li>
  <li><strong>Loom-Arbiter:</strong> Mediates border disputes between the powers tracked in <span data-wiki-link="true" data-page-id="page-major-factions">Major Factions of the Meridian</span>.</li>
</ul>
`.trim();

  const realmsFolderHtml = `
<p>Geographic regions, fractured archipelagos, highland plateaus, and anomalous biomes across Aethelgard.</p>
<ul>
  <li><span data-wiki-link="true" data-page-id="page-glass-archipelago">The Glass Archipelago</span> — Vitrified volcanic atolls surrounding the Meridian rift.</li>
</ul>
`.trim();

  const glassArchipelagoHtml = `
<p>Stretching four hundred leagues east of Port Caldris, <strong>The Glass Archipelago</strong> consists of thirty-seven volcanic islands whose black basalt beaches were fused into translucent obsidian glass during the Crown Spire's collapse.</p>
<div data-callout="true">
  <p><strong>Navigation Hazard:</strong> Conventional iron compasses spin wildly within twelve leagues of the Inner Ring due to surging currents documented in <span data-wiki-link="true" data-page-id="page-aether-resonance">Aether Resonance &amp; Leylines</span>. Captains must hire storm-pilots from the <span data-wiki-link="true" data-page-id="page-major-factions">Major Factions of the Meridian</span>.</p>
</div>
<h2>Ecological Notes</h2>
<p>Salt-cedars root inside hairline fractures of the obsidian cliffs, drawing condensed mist from nocturnal thermal updrafts. Harvested resin from these trees is prized by the <span data-wiki-link="true" data-page-id="page-cobalt-quill">Order of the Cobalt Quill</span> for waterproof ink.</p>
`.trim();

  const mechanicsFolderHtml = `
<p>Foundational systems governing magic, resonant engineering, calendars, currencies, and physical anomalies in the world.</p>
<ul>
  <li><span data-wiki-link="true" data-page-id="page-aether-resonance">Aether Resonance &amp; Leylines</span> — Harmonics, backlash thresholds, and fuel costs.</li>
</ul>
`.trim();

  const aetherResonanceHtml = `
<p>Arcane craft in Aethelgard is governed by <strong>Aether Resonance</strong>—the disciplined tuning of ambient leyline harmonics through crystalline or forged conduits. Overdrawing a local current triggers glass-frost calcification, the same phenomenon that scarred <span data-wiki-link="true" data-page-id="page-glass-archipelago">The Glass Archipelago</span>.</p>
<h2>Resonance Tier Reference</h2>
<table>
  <tbody>
    <tr>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Tier</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Conduit Material</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Safe Draw Window</p></th>
      <th data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;"><p>Overdraw Risk</p></th>
    </tr>
    <tr>
      <td><p><strong>Tier I — Whisper</strong></p></td>
      <td><p>River quartz</p></td>
      <td><p>45 minutes</p></td>
      <td><p>Mild static fatigue</p></td>
    </tr>
    <tr>
      <td><p><strong>Tier II — Bell</strong></p></td>
      <td><p>Kiln-tempered brass</p></td>
      <td><p>12 minutes</p></td>
      <td><p>Conduit fracture</p></td>
    </tr>
    <tr>
      <td><p><strong>Tier III — Choir</strong></p></td>
      <td><p>Rift obsidian</p></td>
      <td><p>90 seconds</p></td>
      <td><p>Localized glass-frost storm</p></td>
    </tr>
  </tbody>
</table>
<p>Regulation of Tier III conduits remains a central point of contention among the <span data-wiki-link="true" data-page-id="page-major-factions">Major Factions of the Meridian</span>.</p>
`.trim();

  return [
    {
      id: 'col-master-lore',
      ownerId,
      title: 'Master Lore Index',
      icon: '📚',
      kind: 'collection',
      parentId: '',
      order: nowOrder[0],
      contentHtml: masterIndexHtml,
      plainText: stripTags(masterIndexHtml),
      linkedPageIds: [
        'page-major-factions',
        'page-cobalt-quill',
        'page-glass-archipelago',
        'page-aether-resonance',
      ],
    },
    {
      id: 'col-guilds-factions',
      ownerId,
      title: 'Guilds & Factions',
      icon: '🛡️',
      kind: 'collection',
      parentId: '',
      order: nowOrder[1],
      contentHtml: guildsFolderHtml,
      plainText: stripTags(guildsFolderHtml),
      linkedPageIds: ['page-major-factions', 'page-cobalt-quill'],
    },
    {
      id: 'page-major-factions',
      ownerId,
      title: 'Major Factions of the Meridian',
      icon: '⚔️',
      kind: 'page',
      parentId: 'col-guilds-factions',
      order: 0,
      contentHtml: majorFactionsHtml,
      plainText: stripTags(majorFactionsHtml),
      linkedPageIds: ['page-cobalt-quill', 'page-aether-resonance', 'page-glass-archipelago'],
    },
    {
      id: 'page-cobalt-quill',
      ownerId,
      title: 'Order of the Cobalt Quill',
      icon: '✒️',
      kind: 'page',
      parentId: 'page-major-factions',
      order: 0,
      contentHtml: cobaltQuillHtml,
      plainText: stripTags(cobaltQuillHtml),
      linkedPageIds: ['col-master-lore', 'page-glass-archipelago', 'page-major-factions'],
    },
    {
      id: 'col-realms-biomes',
      ownerId,
      title: 'Realms & Biomes',
      icon: '🗺️',
      kind: 'collection',
      parentId: '',
      order: nowOrder[2],
      contentHtml: realmsFolderHtml,
      plainText: stripTags(realmsFolderHtml),
      linkedPageIds: ['page-glass-archipelago'],
    },
    {
      id: 'page-glass-archipelago',
      ownerId,
      title: 'The Glass Archipelago',
      icon: '🏝️',
      kind: 'page',
      parentId: 'col-realms-biomes',
      order: 0,
      contentHtml: glassArchipelagoHtml,
      plainText: stripTags(glassArchipelagoHtml),
      linkedPageIds: ['page-aether-resonance', 'page-major-factions', 'page-cobalt-quill'],
    },
    {
      id: 'col-world-mechanics',
      ownerId,
      title: 'World Mechanics',
      icon: '⚙️',
      kind: 'collection',
      parentId: '',
      order: nowOrder[3],
      contentHtml: mechanicsFolderHtml,
      plainText: stripTags(mechanicsFolderHtml),
      linkedPageIds: ['page-aether-resonance'],
    },
    {
      id: 'page-aether-resonance',
      ownerId,
      title: 'Aether Resonance & Leylines',
      icon: '💠',
      kind: 'page',
      parentId: 'col-world-mechanics',
      order: 0,
      contentHtml: aetherResonanceHtml,
      plainText: stripTags(aetherResonanceHtml),
      linkedPageIds: ['page-glass-archipelago', 'page-major-factions'],
    },
  ];
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

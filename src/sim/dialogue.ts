import { UNIT_SPECS } from '../core/constants';
import { areFactionsHostile } from '../core/diplomacy';
import { emitSound, pushChronicle } from '../core/state';
import type {
  CombatUnit,
  DialogueMessage,
  Faction,
  HeroPortraitId,
  UnitKind,
  WorldState,
} from '../core/types';

export interface CanonicalHeroCodexEntry {
  id: HeroPortraitId;
  name: string;
  title: string;
  faction: Faction;
  factionLabel: string;
  unitKind?: UnitKind;
  skillName: string;
  bio: string;
  quote: string;
}

/**
 * Official Equestria Infection AU Canon Cast (10 playable heroes + Sealed Princess Celestia).
 * Used by both the Grimorio de Cuarentena ("HÉROES" tab) and the reactive Battlefield Dialogue Engine.
 */
export const CANONICAL_CAST: readonly CanonicalHeroCodexEntry[] = [
  {
    id: 'applejack',
    name: 'Applejack',
    title: 'Bastión del Huerto',
    faction: 'healthy',
    factionLabel: 'El Refugio',
    unitKind: 'hero_applejack',
    skillName: '[R] Coz del Huerto',
    bio: 'Sombrero raído, pañuelo manchado y vendas de campo. Tras evacuar a los últimos granjeros de Sweet Apple Acres, sostiene la primera barricada del Refugio.',
    quote: '«Mientras quede un solo civil tras esa puerta, nadie cruza mi línea.»',
  },
  {
    id: 'rainbow_dash',
    name: 'Rainbow Dash',
    title: 'Capitana del Alba Quebrada',
    faction: 'healthy',
    factionLabel: 'El Refugio',
    unitKind: 'hero_dawn',
    skillName: '[R] Impacto Sónico',
    bio: 'Gafas rajadas y ala vendada con lino seco. Niega abandonar a quienes quedaron atrás en Ponyville y caza horrores alados sobre el Desierto.',
    quote: '«Si hay que romper el cielo para sacarlas de la oscuridad, lo rompo hoy.»',
  },
  {
    id: 'zecora',
    name: 'Zecora',
    title: 'Alquimista de Ceniza',
    faction: 'healthy',
    factionLabel: 'El Refugio',
    unitKind: 'hero_crown',
    skillName: '[R] Decocción Solar',
    bio: 'Chamán cebra de aros de bronce y capucha de lienzo. Sus destilados de ámbar y ceniza cauterizan el micelio y purgan la sangre corrupta.',
    quote: '«No vence el acero a la fiebre que brota; solo el fuego amargo la raíz derrota.»',
  },
  {
    id: 'shining_armor',
    name: 'Shining Armor',
    title: 'Capitán del Portón',
    faction: 'canterlot',
    factionLabel: 'La Aguja Sellada',
    unitKind: 'hero_shining',
    skillName: '[R] Égida de Canterlot',
    bio: 'Yelmo real partido y cicatriz en la ceja. Sostuvo la cúpula de Canterlot el Día Cero hasta colapsar; ahora vigila la única rampa del Peñón.',
    quote: '«Mi escudo se agrietó el Día Cero, pero jamás cayó. ¡Que vengan!»',
  },
  {
    id: 'cadance',
    name: 'Princesa Cadance',
    title: 'Portadora del Relicario',
    faction: 'canterlot',
    factionLabel: 'La Aguja Sellada',
    unitKind: 'hero_cadance',
    skillName: '[R] Cántico del Relicario',
    bio: 'Velo de luto y máscara de peste ceremonial a medio alzar. Sostiene la humanidad de Canterlot curando tanto a la Guardia como a los refugiados del valle.',
    quote: '«Si olvidamos la piedad allá arriba, la plaga ya nos habrá vencido.»',
  },
  {
    id: 'twilight_sparkle',
    name: 'Twilight Sparkle',
    title: 'Archivista de la Cura',
    faction: 'canterlot',
    factionLabel: 'La Aguja Sellada',
    unitKind: 'hero_twilight',
    skillName: '[R] Purga de la Archivista',
    bio: 'Ojeras febriles, tomo encadenado y cuerno resquebrajado. Se niega a aceptar la pérdida de sus amigas y disecciona cada brote buscando una reversión.',
    quote: '«Debe haber una fórmula que las devuelva... no puedo aceptar que ya no estén.»',
  },
  {
    id: 'luna',
    name: 'Princesa Luna',
    title: 'Regente de la Vigilia',
    faction: 'canterlot',
    factionLabel: 'La Aguja Sellada',
    unitKind: 'spire_commander',
    skillName: '[R] Juicio Lunar',
    bio: 'Armadura de bronce oscuro y media luna. Comanda la Aguja mientras Celestia duerme sellada, desatando su fuerza suprema bajo la Luna de Sangre.',
    quote: '«Esta noche me pertenece, plaga. Y bajo mi luna, no quedará rastro de tu hambre.»',
  },
  {
    id: 'fluttershy',
    name: 'Fluttershy',
    title: 'Madre de la Polilla',
    faction: 'infected',
    factionLabel: 'La Plaga (El Nido)',
    unitKind: 'apex_moth',
    skillName: '[R] Enjambre de Polilla',
    bio: 'Antenas plumosas y enormes alas fúngicas con ocelos. Susurra dulcemente a las crías del Nido mientras ahoga el valle en esporas.',
    quote: '«No llores... aquí dentro del Nido nadie vuelve a pasar frío ni soledad.»',
  },
  {
    id: 'pinkie_pie',
    name: 'Pinkie Pie',
    title: 'Heraldo de la Histeria',
    faction: 'infected',
    factionLabel: 'La Plaga (El Nido)',
    unitKind: 'apex_pinkie',
    skillName: '[R] Fiesta de Sangre',
    bio: 'Crin desinflada y sonrisa rasgada hasta los pómulos. Hace payasadas entre los muros en ruinas antes de lanzarse entre carcajadas desgarradoras.',
    quote: '«¡Nadie se va antes del pastel! ¡Prometimos reír hasta que duelan los huesos!»',
  },
  {
    id: 'rarity',
    name: 'Rarity',
    title: 'Tejedora de Cristal Corrupto',
    faction: 'infected',
    factionLabel: 'La Plaga (El Nido)',
    unitKind: 'apex_chimera',
    skillName: '[R] Catedral de Cristal',
    bio: 'Porcelana agrietada por espinas de cristal burdeos que desgarraron su tórax. Cose vestiduras de hueso y cristal sobre los restos de Ponyville.',
    quote: '«El marfil y el rubí combinan tan bien con la sangre fresca, querida...»',
  },
  {
    id: 'celestia',
    name: 'Princesa Celestia',
    title: 'La Portadora Sellada',
    faction: 'canterlot',
    factionLabel: 'Evento de Fase IV · Destino Dual',
    skillName: '[T] Juicio Solar de Celestia',
    bio: 'Ojos vendados con lino dorado ardiente. Duerme sellada sobre la Aguja sosteniendo un sol moribundo; su despertar en Fase IV rasga las nubes cenicientas... a un precio terrible.',
    quote: '«Tomad este último fuego, mis pequeñas ponis... antes de que el sol se apague.»',
  },
];

interface PairDialogueSpec {
  id: string;
  a: UnitKind;
  b: UnitKind;
  requireHostile?: boolean;
  requirePeaceful?: boolean;
  lines: Array<{
    speaker: 'a' | 'b';
    text: string;
    tone: DialogueMessage['tone'];
  }>;
}

const ENCOUNTER_DIALOGUES: readonly PairDialogueSpec[] = [
  // === EX-FRIENDS: REFUGIO VS PLAGA ===
  {
    id: 'enc_aj_fluttershy',
    a: 'hero_applejack',
    b: 'apex_moth',
    lines: [
      {
        speaker: 'a',
        text: '¿Fluttershy...? Esas alas no son tuyas. Perdóname, cariño, pero no cruzarás el portón.',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: 'Shhh... las esporas abrigan tanto, Applejack... ya ningún animalito tiembla aquí.',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_aj_pinkie',
    a: 'hero_applejack',
    b: 'apex_pinkie',
    lines: [
      {
        speaker: 'a',
        text: 'Deja de reírte así, Pinkie. ¡Esa voz rota ya no eres tú!',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¡Ja—crac—ja! ¿Por qué nadie quiere venir a mi última fiesta, AJ?',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_aj_rarity',
    a: 'hero_applejack',
    b: 'apex_chimera',
    lines: [
      {
        speaker: 'a',
        text: 'Rarity... esos cristales te están partiendo por dentro. ¡Aguanta, por favor!',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¿No ves lo divino que brilla el rubí sobre el hueso fresco, querida? Acércate...',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_rd_fluttershy',
    a: 'hero_dawn',
    b: 'apex_moth',
    lines: [
      {
        speaker: 'a',
        text: '¡Ey, Shy! Mírame, ¡soy Dash! Baja de esa nube de esporas de una vez...',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: 'Ya no le tengo miedo a las alturas, Rainbow... ni siquiera a caerte encima.',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_rd_pinkie',
    a: 'hero_dawn',
    b: 'apex_pinkie',
    lines: [
      {
        speaker: 'a',
        text: 'Maldita sea, Pinkie... te juré que volvería por ti a Ponyville el Día Uno.',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¡Promesa rota, promesa rota! ¡Te arrancaré el ala sana para que no te escapes!',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_rd_rarity',
    a: 'hero_dawn',
    b: 'apex_chimera',
    lines: [
      {
        speaker: 'a',
        text: '¿Qué demonios te hizo esa plaga, Rarity...? Voy a acabar con tu sufrimiento.',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¡No te atrevas a manchar mi vestido de cristal y tendón, insolente!',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_zecora_rarity',
    a: 'hero_crown',
    b: 'apex_chimera',
    lines: [
      {
        speaker: 'a',
        text: 'Cristal maldito y carne rota; el veneno que te viste, tu alma entera agota.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_zecora_fluttershy',
    a: 'hero_crown',
    b: 'apex_moth',
    lines: [
      {
        speaker: 'a',
        text: 'Donde hubo dulzura hoy anida la plaga; mi humo de ceniza tu vuelo apaga.',
        tone: 'solemn',
      },
    ],
  },

  // === EX-FRIENDS: CANTERLOT (TWILIGHT / LUNA / SHINING / CADANCE) VS PLAGA ===
  {
    id: 'enc_twi_fluttershy',
    a: 'hero_twilight',
    b: 'apex_moth',
    lines: [
      {
        speaker: 'a',
        text: 'Fluttershy... anoté cada fase de tu contagio buscando revertirlo. Te fallé...',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: 'Tus libros huelen a ceniza, Twilight... ven a escuchar cómo respiran los hongos.',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_twi_pinkie',
    a: 'hero_twilight',
    b: 'apex_pinkie',
    lines: [
      {
        speaker: 'a',
        text: 'Sus cuerdas vocales están desgarradas y aun así sigue riendo... ¡Purguen el sector!',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¡Llegó la princesa de la torre! ¡Qué bonito sombrero de funeral traes, Twi!',
        tone: 'horror',
      },
    ],
  },
  {
    id: 'enc_twi_rarity',
    a: 'hero_twilight',
    b: 'apex_chimera',
    lines: [
      {
        speaker: 'a',
        text: 'Rarity... el cristal corrupto reemplazó toda su magia. ¡Que la Aguja tenga piedad!',
        tone: 'tragic',
      },
    ],
  },
  {
    id: 'enc_luna_rarity',
    a: 'spire_commander',
    b: 'apex_chimera',
    lines: [
      {
        speaker: 'a',
        text: 'He caminado por mil pesadillas, abominación. Esta noche cerraré la tuya para siempre.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_luna_fluttershy',
    a: 'spire_commander',
    b: 'apex_moth',
    lines: [
      {
        speaker: 'a',
        text: 'El Elemento de la Bondad reducido a enjambre... Descansa al fin bajo mi luna.',
        tone: 'tragic',
      },
    ],
  },

  // === FRACTURED BONDS: CANTERLOT <-> REFUGIO (CHANGES BY DIPLOMACY!) ===
  {
    id: 'enc_twi_aj_peace',
    a: 'hero_twilight',
    b: 'hero_applejack',
    requirePeaceful: true,
    lines: [
      {
        speaker: 'a',
        text: '¡Applejack! Sigues viva... Sostén el valle, juro que aún busco la cura en la Aguja.',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¿Ahora bajas de tu peñón de mármol, Twilight? Llegas tarde... pero nos haces falta.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_twi_aj_hostile',
    a: 'hero_twilight',
    b: 'hero_applejack',
    requireHostile: true,
    lines: [
      {
        speaker: 'a',
        text: '¡No nos obliguen a sellar el valle con fuego, Applejack! ¡El virus ya camina entre ustedes!',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: '¡Nos encerraron afuera el Día Cero! ¡Nadie de Canterlot toca al Refugio!',
        tone: 'tragic',
      },
    ],
  },
  {
    id: 'enc_twi_rd_peace',
    a: 'hero_twilight',
    b: 'hero_dawn',
    requirePeaceful: true,
    lines: [
      {
        speaker: 'a',
        text: '¡Rainbow! Tu ala... ¿cuánto tiempo llevan aguantando allá abajo sin refuerzos?',
        tone: 'tragic',
      },
      {
        speaker: 'b',
        text: 'Demasiado, Twi. Menos notas de archivo y más lanzas solares sobre el Nido.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_twi_rd_hostile',
    a: 'hero_twilight',
    b: 'hero_dawn',
    requireHostile: true,
    lines: [
      {
        speaker: 'a',
        text: '¡Retrocede, Rainbow! Si rompen la cuarentena de la Aguja, Equestria muere entera.',
        tone: 'tragic',
      },
    ],
  },
  {
    id: 'enc_zecora_twi',
    a: 'hero_crown',
    b: 'hero_twilight',
    lines: [
      {
        speaker: 'a',
        text: 'Princesa de libros en torre cerrada, el remedio no crece en piedra sellada.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_cadance_aj_peace',
    a: 'hero_cadance',
    b: 'hero_applejack',
    requirePeaceful: true,
    lines: [
      {
        speaker: 'a',
        text: 'Trae a tus heridos cerca de mi relicario, Applejack. No todos en Canterlot cerraron el corazón.',
        tone: 'solemn',
      },
    ],
  },
  {
    id: 'enc_shining_twi_bond',
    a: 'hero_shining',
    b: 'hero_twilight',
    lines: [
      {
        speaker: 'a',
        text: '¡Detrás de mi escudo, Twily! Igual que cuando eras una potranca en Canterlot.',
        tone: 'solemn',
      },
      {
        speaker: 'b',
        text: 'No te quedes solo en la rampa, Shining... ya perdí a demasiados.',
        tone: 'tragic',
      },
    ],
  },
  {
    id: 'enc_shining_cadance_bond',
    a: 'hero_shining',
    b: 'hero_cadance',
    lines: [
      {
        speaker: 'a',
        text: 'Mientras quede un solo ladrillo de la Aguja, no te tocarán, Cadance.',
        tone: 'solemn',
      },
    ],
  },
];

export function enqueueDialogue(
  state: WorldState,
  msg: DialogueMessage,
  opts?: { forceImmediate?: boolean; dedupeKey?: string },
): boolean {
  if (opts?.dedupeKey && state.triggeredDialogues.includes(opts.dedupeKey)) {
    return false;
  }

  let accepted = false;
  if (opts?.forceImmediate) {
    state.activeDialogue = { ...msg, remaining: msg.duration };
    state.stats.dialoguesHeard += 1;
    emitSound(state, 'dialogue_chime', state.worldWidth * 0.5, 0.72);
    accepted = true;
  } else if (!state.activeDialogue) {
    state.activeDialogue = { ...msg, remaining: msg.duration };
    state.stats.dialoguesHeard += 1;
    emitSound(state, 'dialogue_chime', state.worldWidth * 0.5, 0.65);
    accepted = true;
  } else if (state.dialogueQueue.length < 3) {
    state.dialogueQueue.push(msg);
    accepted = true;
  }

  if (accepted && opts?.dedupeKey) {
    state.triggeredDialogues.push(opts.dedupeKey);
  }
  return accepted;
}

export function dismissActiveDialogue(state: WorldState): void {
  state.activeDialogue = null;
  if (state.dialogueQueue.length > 0) {
    const next = state.dialogueQueue.shift()!;
    state.activeDialogue = { ...next, remaining: next.duration };
    state.stats.dialoguesHeard += 1;
  }
}

export function triggerHeroArrivalDialogue(state: WorldState, kind: UnitKind): void {
  const spec = UNIT_SPECS[kind];
  if (!spec.isHero || !spec.portraitId || !spec.loreQuote) return;
  const key = `arrive_${kind}`;
  if (state.triggeredDialogues.includes(key)) return;
  if (state.activeDialogue || state.dialogueCooldown > 2.5) return;

  enqueueDialogue(
    state,
    {
      id: key,
      speakerId: spec.portraitId,
      speakerName: spec.name,
      speakerTitle: spec.heroTitle ?? spec.stageLabel,
      speakerFaction: spec.faction,
      text: spec.loreQuote.replace(/^«|»$/g, ''),
      duration: 5.2,
      tone: spec.faction === 'infected' ? 'horror' : spec.faction === 'canterlot' ? 'solemn' : 'tragic',
    },
    { dedupeKey: key },
  );
  state.dialogueCooldown = 7.0;
}

export function triggerHeroFallDialogue(state: WorldState, fallen: CombatUnit): void {
  const spec = UNIT_SPECS[fallen.kind];
  if (!spec.isHero || !spec.portraitId) return;
  const key = `fall_${fallen.kind}`;
  const fallLines: Partial<Record<UnitKind, string>> = {
    hero_applejack: 'Sostengan... el portón... díganle a Big Mac que aguanté hasta el final...',
    hero_dawn: 'Maldita sea... ya no siento las alas... no miren atrás, ¡sigan luchando!',
    hero_crown: 'La ceniza reclama mis huesos al fin... que el fuego no muera en este confín.',
    hero_shining: 'Twily... Cadance... cierren la rampa... el escudo... ya no resiste...',
    hero_cadance: 'No dejen que el odio gane allá arriba... recuérdennos como fuimos...',
    hero_twilight: 'Estaba tan cerca de la fórmula... perdóname... a todas...',
    spire_commander: 'Hermana... la noche me abandona... ¡que el último sol nos juzgue!',
    apex_moth: 'Al fin... silencio... ya no escucho el zumbido en mi cabeza...',
    apex_pinkie: 'Ja... ja... se apagaron las velas... qué frío hace sin música...',
    apex_chimera: 'El cristal... se quiebra... por favor, no me miren así...',
  };
  const line = fallLines[fallen.kind];
  if (!line) return;

  enqueueDialogue(
    state,
    {
      id: key,
      speakerId: spec.portraitId,
      speakerName: spec.name,
      speakerTitle: `${spec.heroTitle ?? spec.stageLabel} · Caída`,
      speakerFaction: spec.faction,
      text: line,
      duration: 5.6,
      tone: 'tragic',
    },
    { dedupeKey: key },
  );
}

/**
 * Advances active dialogue timers, pops queued exchanges, and scans every ~0.9s for
 * dramatic canonical ex-friend encounters on the battlefield!
 */
export function updateDialogueSystem(state: WorldState, dt: number): void {
  if (state.dialogueCooldown > 0) {
    state.dialogueCooldown = Math.max(0, state.dialogueCooldown - dt);
  }

  if (state.activeDialogue) {
    state.activeDialogue.remaining -= dt;
    if (state.activeDialogue.remaining <= 0) {
      state.activeDialogue = null;
      if (state.dialogueQueue.length > 0) {
        const next = state.dialogueQueue.shift()!;
        state.activeDialogue = { ...next, remaining: next.duration };
        state.stats.dialoguesHeard += 1;
        emitSound(state, 'dialogue_chime', state.worldWidth * 0.5, 0.55);
      }
    }
  } else if (state.dialogueQueue.length > 0) {
    const next = state.dialogueQueue.shift()!;
    state.activeDialogue = { ...next, remaining: next.duration };
    state.stats.dialoguesHeard += 1;
    emitSound(state, 'dialogue_chime', state.worldWidth * 0.5, 0.62);
  }

  // Only scan for new ex-friend encounters when dialogue channel is quiet
  if (state.activeDialogue || state.dialogueQueue.length > 0 || state.dialogueCooldown > 0) {
    return;
  }

  state.dialogueScanTimer -= dt;
  if (state.dialogueScanTimer > 0) return;
  state.dialogueScanTimer = 0.85;

  const heroes = state.units.filter((u) => u.hp > 0 && UNIT_SPECS[u.kind].isHero);
  if (heroes.length < 2) return;

  for (const spec of ENCOUNTER_DIALOGUES) {
    if (state.triggeredDialogues.includes(spec.id)) continue;
    const unitA = heroes.find((u) => u.kind === spec.a);
    const unitB = heroes.find((u) => u.kind === spec.b);
    if (!unitA || !unitB) continue;

    // Require close battlefield proximity AND compatible elevation (no chatting through 66px solid mountain rock!)
    if (Math.abs(unitA.x - unitB.x) > 270) continue;
    const eitherFlying = Boolean(UNIT_SPECS[spec.a].isFlying || UNIT_SPECS[spec.b].isFlying);
    if (unitA.elevation !== unitB.elevation && !eitherFlying) continue;

    const hostile = areFactionsHostile(state, unitA.faction, unitB.faction);
    if (spec.requireHostile && !hostile) continue;
    if (spec.requirePeaceful && hostile) continue;

    // Trigger this tragic two-beat encounter!
    state.triggeredDialogues.push(spec.id);
    const specA = UNIT_SPECS[spec.a];
    const specB = UNIT_SPECS[spec.b];
    if (!specA.portraitId || !specB.portraitId) continue;

    for (let i = 0; i < spec.lines.length; i++) {
      const line = spec.lines[i]!;
      const isA = line.speaker === 'a';
      const sp = isA ? specA : specB;
      const ls = isA ? specB : specA;
      const msg: DialogueMessage = {
        id: `${spec.id}_${i}`,
        speakerId: sp.portraitId!,
        speakerName: sp.name,
        speakerTitle: sp.heroTitle ?? sp.stageLabel,
        speakerFaction: sp.faction,
        listenerId: ls.portraitId!,
        listenerName: ls.name,
        text: line.text,
        duration: 5.8,
        tone: line.tone,
      };
      enqueueDialogue(state, msg);
    }

    pushChronicle(
      state,
      `✦ ${specA.name} y ${specB.name} se cruzan entre las cenizas del frente.`,
      hostile ? 'warn' : 'info',
    );
    state.dialogueCooldown = 11.0;
    break;
  }
}

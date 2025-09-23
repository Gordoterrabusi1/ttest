(function (global) {
  const COLOR_PRESET_LIST = [
    ['BLANCO', '#FFFFFF'],
    ['WHITE', '#FFFFFF'],
    ['HUESO', '#F5F1E6'],
    ['MARFIL', '#F3EDE2'],
    ['CREMA', '#F3EAD8'],
    ['NUDE', '#E6D7C9'],
    ['ARENA', '#E9D8B4'],
    ['BEIGE', '#D6C3A5'],
    ['SAND', '#D6C3A5'],
    ['CAMEL', '#C79B63'],
    ['CARAMELO', '#C26A33'],
    ['COGNAC', '#A3593B'],
    ['MARRON', '#8B5E3C'],
    ['MARRÓN', '#8B5E3C'],
    ['CHOCOLATE', '#5D3A1A'],
    ['CACAO', '#6B4F3A'],
    ['CAFE', '#6B4F3A'],
    ['CAFÉ', '#6B4F3A'],
    ['TABACO', '#7A5230'],
    ['TERRACOTA', '#E2725B'],
    ['TERRACOTTA', '#E2725B'],
    ['TERRA', '#D97746'],
    ['LADRILLO', '#C6421B'],
    ['OXIDO', '#B45309'],
    ['ÓXIDO', '#B45309'],
    ['OXIDADO', '#B45309'],
    ['OXIDADA', '#B45309'],
    ['RUST', '#B45309'],
    ['MOSTAZA', '#E0B10D'],
    ['MOSTAZA VIEJA', '#B45309'],
    ['AMARILLO', '#FACC15'],
    ['AMARILLO PATITO', '#FDE047'],
    ['AMARILLO NEON', '#FFE733'],
    ['DORADO', '#FBBF24'],
    ['ORO', '#F59E0B'],
    ['NARANJA', '#FB923C'],
    ['CORAL', '#F97362'],
    ['SALMON', '#FA8072'],
    ['SALMÓN', '#FA8072'],
    ['ROJO', '#DC2626'],
    ['RED', '#DC2626'],
    ['CEREZA', '#BE123C'],
    ['RUBI', '#BE123C'],
    ['RUBÍ', '#BE123C'],
    ['ESCARLATA', '#B91C1C'],
    ['BORDO', '#7F1D1D'],
    ['BORDÓ', '#7F1D1D'],
    ['BURDEO', '#7F1D1D'],
    ['BORGOÑA', '#7F1D1D'],
    ['BURGUNDY', '#7F1D1D'],
    ['VINOTINTO', '#6B0F1A'],
    ['VINOTINTO OSCURO', '#5B0A10'],
    ['VINO', '#6B0F1A'],
    ['GRANATE', '#7B2B2B'],
    ['MAGENTA', '#DB2777'],
    ['FUCSIA', '#E11D48'],
    ['ROSA', '#F472B6'],
    ['PALO DE ROSA', '#F4A9A9'],
    ['ROSA VIEJO', '#F4A9A9'],
    ['ROSA CLARO', '#F9A8D4'],
    ['ROSA BEBE', '#FBCFE8'],
    ['ROSA BEBÉ', '#FBCFE8'],
    ['LILA', '#C4B5FD'],
    ['LAVANDA', '#C8B5FF'],
    ['VIOLETA', '#8B5CF6'],
    ['MORADO', '#6D28D9'],
    ['PURPURA', '#7C3AED'],
    ['PÚRPURA', '#7C3AED'],
    ['MALVA', '#A855F7'],
    ['CELESTE', '#38BDF8'],
    ['CELESTE CLARO', '#BAE6FD'],
    ['CELESTE OSCURO', '#0EA5E9'],
    ['CIELO', '#38BDF8'],
    ['AQUA', '#22D3EE'],
    ['ACQUA', '#22D3EE'],
    ['AGUA', '#67E8F9'],
    ['AGUAMARINA', '#67E8F9'],
    ['TURQUESA', '#2DD4BF'],
    ['TEAL', '#0D9488'],
    ['PETROLEO', '#0F766E'],
    ['PETRÓLEO', '#0F766E'],
    ['AZUL', '#2563EB'],
    ['AZUL FRANCIA', '#2563EB'],
    ['AZULINO', '#1D4ED8'],
    ['AZUL REY', '#1D4ED8'],
    ['AZUL OSCURO', '#1E3A8A'],
    ['AZUL MARINO', '#1E3A8A'],
    ['NAVY', '#1E3A8A'],
    ['JEAN', '#1E3A8A'],
    ['DENIM', '#1E3A8A'],
    ['INDIGO', '#4338CA'],
    ['ÍNDIGO', '#4338CA'],
    ['AZUL PETROLEO', '#0F4C75'],
    ['AZUL PETRÓLEO', '#0F4C75'],
    ['VERDE', '#16A34A'],
    ['VERDE CLARO', '#22C55E'],
    ['VERDE OSCURO', '#166534'],
    ['VERDE MILITAR', '#4D6A39'],
    ['MILITAR', '#4D6A39'],
    ['VERDE OLIVA', '#4D7C0F'],
    ['OLIVA', '#4D7C0F'],
    ['CAQUI', '#6B8E23'],
    ['KAKI', '#6B8E23'],
    ['CAQUI CLARO', '#A3B86D'],
    ['PISTACHO', '#65A30D'],
    ['MENTA', '#34D399'],
    ['MENTOL', '#34D399'],
    ['LIMA', '#84CC16'],
    ['ESMERALDA', '#10B981'],
    ['EMERALD', '#10B981'],
    ['MUSGO', '#3F6212'],
    ['GRIS', '#6B7280'],
    ['GRIS CLARO', '#D1D5DB'],
    ['GRIS OSCURO', '#374151'],
    ['GRIS MELANGE', '#A0AEC0'],
    ['MELANGE', '#A0AEC0'],
    ['MELANGE GRIS', '#A0AEC0'],
    ['GRIS TOPO', '#4B5563'],
    ['GRIS GRAFITO', '#1F2937'],
    ['PLOMO', '#4B5563'],
    ['PLOMO CLARO', '#9CA3AF'],
    ['PLOMO OSCURO', '#374151'],
    ['ACERO', '#94A3B8'],
    ['PLATA', '#E5E7EB'],
    ['PLATEADO', '#E5E7EB'],
    ['PLATA VIEJA', '#9CA3AF'],
    ['GRAFITO', '#1F2937'],
    ['CARBON', '#111827'],
    ['CARBÓN', '#111827'],
    ['ANTRACITA', '#111827'],
    ['NEGRO', '#111827'],
    ['BLACK', '#111827'],
    ['AZABACHE', '#0F172A'],
    ['CHARCOAL', '#1F2937'],
    ['BRONCE', '#B45309'],
    ['COBRE', '#B45309'],
    ['CHAMPAGNE', '#F8EBD7'],
    ['CRUDO', '#F3F0E4'],
    ['NATURAL', '#F5F5DC'],
    ['HIELO', '#E0F2FE'],
    ['PERLA', '#F3E8FF'],
    ['IVORY', '#F3EDE2'],
    ['TAUPE', '#B6A28E'],
    ['CAQUI ARENA', '#D5C29E'],
    ['TRIGO', '#F3E8C2'],
    ['MULTICOLOR', 'linear-gradient(135deg, #f97362, #22d3ee)'],
    ['MULTICOLOR 1', 'linear-gradient(135deg, #f97362, #22d3ee)'],
    ['ESTAMPADO', 'linear-gradient(135deg, #0ea5e9, #a855f7)'],
    ['ESTAMPADA', 'linear-gradient(135deg, #0ea5e9, #a855f7)'],
    ['ANIMAL PRINT', 'linear-gradient(135deg, #78350f, #f59e0b)'],
    ['LEOPARDO', 'linear-gradient(135deg, #78350f, #f59e0b)'],
    ['ZEBRA', 'linear-gradient(135deg, #111827, #f8fafc)'],
    ['OXFORD', '#0F172A'],
    ['JEANS', '#1E3A8A'],
    ['STONE', '#B4BEC9'],
    ['PIEDRA', '#B4BEC9'],
    ['PLOMO GASTADO', '#94A3B8'],
    ['BRONCE VIEJO', '#965314'],
    ['TAN', '#D1A372'],
    ['SAHARA', '#D6B27D'],
    ['CARAMELO CLARO', '#D9A657']
  ];

  const COLOR_PRESETS = COLOR_PRESET_LIST.reduce((acc, [key, value]) => {
    acc[key] = value;
    return acc;
  }, {});

  const COLOR_PRESET_KEYS = Object.keys(COLOR_PRESETS).sort((a, b) => b.length - a.length);

  function normalizeColourKey(raw) {
    return String(raw ?? '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function findPresetColour(raw) {
    if (!raw) return null;
    const normalized = normalizeColourKey(raw);
    if (!normalized) return null;
    if (COLOR_PRESETS[normalized]) return COLOR_PRESETS[normalized];

    for (const key of COLOR_PRESET_KEYS) {
      if (normalized.includes(key)) return COLOR_PRESETS[key];
    }

    const tokens = normalized.split(/[\s\-\/_]+/);
    for (const token of tokens) {
      if (COLOR_PRESETS[token]) return COLOR_PRESETS[token];
    }
    return null;
  }

  function hashColourToHsl(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
      hash = ((hash << 5) - hash) + input.charCodeAt(i);
      hash |= 0;
    }
    const hue = Math.abs(hash) % 360;
    const sat = 50 + (Math.abs(hash >> 7) % 30);
    const light = 45 + (Math.abs(hash >> 4) % 20);
    return `hsl(${hue}, ${sat}%, ${light}%)`;
  }

  function buildColourSwatchStyle(raw) {
    const value = String(raw ?? '').trim();
    if (!value) return 'background-color: #E2E8F0;';

    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
      return `background-color: ${value.toUpperCase()};`;
    }
    if (/^(?:rgb|hsl)a?\(/i.test(value)) {
      return `background: ${value};`;
    }

    const preset = findPresetColour(value);
    const resolved = preset || hashColourToHsl(normalizeColourKey(value));

    if (typeof resolved === 'string' && resolved.startsWith('linear-gradient')) {
      return `background-image: ${resolved};`;
    }
    if (typeof resolved === 'string' && (resolved.startsWith('hsl') || resolved.startsWith('rgb'))) {
      return `background: ${resolved};`;
    }
    return `background-color: ${resolved};`;
  }

  global.ColourUtils = {
    COLOR_PRESET_LIST,
    COLOR_PRESETS,
    COLOR_PRESET_KEYS,
    normalizeColourKey,
    findPresetColour,
    hashColourToHsl,
    buildColourSwatchStyle,
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Catálogo machine-readable de consultas del visor IDEJuy.
// Fuente de verdad para aliases, referencias espaciales y ejemplos de plan.

export const queryCatalog = {
  defaults: {
    nearBufferMeters: 2000
  },

  departments: [
    { key: 'capital', name: 'Capital' },
    { key: 'el carmen', name: 'El Carmen' },
    { key: 'ledesma', name: 'Ledesma' },
    { key: 'palpala', name: 'Palpalá' },
    { key: 'perico', name: 'Perico' },
    { key: 'san antonio', name: 'San Antonio' },
    { key: 'san pedro', name: 'San Pedro' },
    { key: 'santa barbara', name: 'Santa Bárbara' },
    { key: 'santa catalina', name: 'Santa Catalina' },
    { key: 'tilcara', name: 'Tilcara' },
    { key: 'valle grande', name: 'Valle Grande' },
    { key: 'yavi', name: 'Yavi' },
    { key: 'humahuaca', name: 'Humahuaca' },
    { key: 'cochinoca', name: 'Cochinoca' },
    { key: 'rinconada', name: 'Rinconada' },
    { key: 'susques', name: 'Susques' }
  ],

  healthLayers: {
    caps: 'geonode:efectores_de_salud_caps',
    cic: 'geonode:efectores_de_salud_cic',
    nodos: 'geonode:efectores_de_salud_nodos',
    puestos: 'geonode:efectores_de_salud_puestos_de_salud'
  },

  healthDefault: 'geonode:efectores_de_salud_puestos_de_salud',

  healthGroups: {
    salud: {
      layers: [
        'geonode:efectores_de_salud_puestos_de_salud',
        'geonode:efectores_de_salud_caps',
        'geonode:efectores_de_salud_cic',
        'geonode:efectores_de_salud_nodos'
      ],
      aliases: ['centros de salud', 'salud publica', 'salud pública', 'efectores de salud']
    }
  },

  referenceEntities: [
    {
      id: 'departamento',
      layer: 'geonode:_38_jujuy_departamentos',
      filterAttribute: 'fna',
      defaultRelation: 'dentro_de',
      aliases: ['departamento', 'depto', 'dpto']
    },
    {
      id: 'corredorBioceanico',
      layer: 'geonode:red_vial_cbc',
      defaultRelation: 'cerca_de',
      aliases: ['corredor bioceanico', 'corredor bioceánico', 'bioceanico', 'bioceánico', 'cbc']
    },
    {
      id: 'fibraOptica',
      layer: 'geonode:traza_de_fibra_optica',
      defaultRelation: 'cerca_de',
      aliases: ['fibra optica', 'fibra óptica', 'traza de fibra', 'traza fibra']
    }
  ],

  targetLayers: [
    {
      id: 'educativos',
      layer: 'geonode:establecimientos_educativos_26092025',
      aliases: ['establecimientos educativos', 'escuelas', 'edificios escolares']
    },
    {
      id: 'seguridad',
      layer: 'geonode:edificios_de_seguridad',
      aliases: [
        'edificios de seguridad',
        'edificio de seguridad',
        'seguridad ciudadana',
        'edificios seguridad',
        'comisaria',
        'comisarias',
        'puesto policial',
        'puestos policiales',
        'policia',
        'policiales'
      ]
    },
    {
      id: 'localidades',
      layer: 'geonode:localidades_censales_puntos_jujuy',
      aliases: ['localidades censales', 'ciudades', 'localidades']
    },
    {
      id: 'departamentos',
      layer: 'geonode:_38_jujuy_departamentos',
      aliases: ['departamentos', 'departamento']
    },
    {
      id: 'fibra',
      layer: 'geonode:traza_de_fibra_optica',
      aliases: ['traza de fibra', 'fibra optica', 'fibra', 'fibra óptica']
    },
    {
      id: 'corredor',
      layer: 'geonode:red_vial_cbc',
      aliases: ['corredor bioceanico', 'corredor bioceánico', 'traza del corredor', 'corredor', 'cbc']
    },
    {
      id: 'rutas',
      layer: 'geonode:rutas_provinciales',
      aliases: ['red vial', 'ruta provincial', 'ruta', 'rutas', 'traza vial']
    },
    {
      id: 'puertosCbc',
      layer: 'geonode:puerto_cbc',
      aliases: [
        'puertos maritimos',
        'puertos marítimos',
        'puertos cbc',
        'cbc puertos',
        'puerto cbc',
        'terminales portuarias',
        'terminal portuaria'
      ]
    }
  ],

  examples: [
    'mostrame los centros de salud cercanos al corredor bioceanico',
    'mostrame los edificios de seguridad cercanos al corredor bioceanico',
    'mostrame los establecimientos educativos cercanos a la fibra optica',
    '¿Qué establecimientos educativos están dentro del departamento Humahuaca?',
    'mostrame la traza de fibra óptica y las localidades censales'
  ]
}

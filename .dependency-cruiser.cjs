/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'G4',
      comment: 'Nada em api/src/http/ pode importar @prisma/client nem módulos de api/src/repositories/.',
      severity: 'error',
      from: {
        path: '^api/src/http/',
      },
      to: {
        path: '(^api/src/repositories/|node_modules/@prisma/client(/|$)|^@prisma/client(/|$))',
      },
    },
    {
      name: 'G6',
      comment: 'Nada em api/src/services/ pode importar express, multer ou módulos de api/src/http/ (inclusive import type).',
      severity: 'error',
      from: {
        path: '^api/src/services/',
      },
      to: {
        path: '(^api/src/http/|node_modules/(express|multer|@types/express|@types/multer)(/|$)|^(express|multer|@types/express|@types/multer)(/|$))',
      },
    },
    {
      name: 'G7',
      comment: 'O pacote openai só pode ser importado em api/src/integrations/.',
      severity: 'error',
      from: {
        path: '^(api/src|web/src)/',
        pathNot: '^api/src/integrations/',
      },
      to: {
        path: '(node_modules/openai(/|$)|^openai(/|$))',
      },
    },
    {
      name: 'G8',
      comment: 'Nada em web/ pode importar arquivos de api/ (inclusive import type).',
      severity: 'error',
      from: {
        path: '^web/',
      },
      to: {
        path: '^api/',
      },
    },
    {
      name: 'G9',
      comment: 'Nenhuma importação circular em api/src/ nem em web/src/.',
      severity: 'error',
      from: {
        path: '^(api/src|web/src)/',
      },
      to: {
        circular: true,
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    moduleSystems: ['es6', 'cjs', 'tsd'],
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'],
    },
  },
}


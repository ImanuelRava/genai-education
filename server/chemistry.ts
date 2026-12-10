import type { Express, Request, Response } from 'express';

export const MOLECULES: Record<string, string> = {
  phenyl_boronic: 'B(c1ccccc1)(O)O',
  '1_bromopropane': 'CCCBr',
  tetramethyltin: 'C[Sn](C)(C)C',
  styrene: 'C=Cc1ccccc1',
  phenylacetylene: 'C#Cc1ccccc1',
  bromobenzene: 'Brc1ccccc1',
  phenylmagnesium_bromide: 'Br[Mg]c1ccccc1',
  phenylzinc_bromide: '[Zn]Brc1ccccc1',
  tributylphenylstannane: 'CCCC[Sn](CCCC)(CCCC)c1ccccc1',
  iodobenzene: 'Ic1ccccc1',
  chlorobenzene: 'Clc1ccccc1',
  trimethylphenylsilane: 'C[Si](C)(C)c1ccccc1',
  morpholine: 'C1COCCN1',
  vinyl_triflate: 'C=CC(=O)OS(=O)(=O)C(F)(F)F',
  acrylate: 'C=CC(=O)O',
  tert_butyl_bromide: 'CC(C)(C)Br',
  ethyl_4_bromobenzoate: 'CC(=O)Oc1ccc(Br)cc1',
  '4_bromoacetophenone': 'Cc(=O)c1ccc(Br)cc1',
  '4_bromobenzaldehyde': 'O=Cc1ccc(Br)cc1',
  '4_bromobenzonitrile': 'N#Cc1ccc(Br)cc1',
  anisole: 'COc1ccccc1',
  nitrobenzene: 'O=[N+]([O-])c1ccccc1',
  aniline: 'Nc1ccccc1',
  triphenylphosphine: 'P(c1ccccc1)(c1ccccc1)c1ccccc1',
  phenol: 'Oc1ccccc1',
};

export const REACTION_SCHEMES: Record<string, { smarts: string; label: string; conditions: string }> = {
  suzuki: {
    smarts: 'Brc1ccccc1.B(c1ccccc1)(O)O>>c1ccc(-c2ccccc2)cc1',
    label: 'Suzuki-Miyaura Coupling',
    conditions: 'Pd catalyst, Base',
  },
  heck: {
    smarts: 'Brc1ccccc1.C=CC>>c1ccc(C=CC)cc1',
    label: 'Heck Reaction',
    conditions: 'Pd catalyst, Base',
  },
  sonogashira: {
    smarts: 'Brc1ccccc1.C#Cc1ccccc1>>c1ccc(C#Cc2ccccc2)cc1',
    label: 'Sonogashira Coupling',
    conditions: 'Pd/Cu catalyst, Amine base',
  },
  buchwald: {
    smarts: 'Brc1ccccc1.Nc1ccccc1>>c1ccc(Nc2ccccc2)cc1',
    label: 'Buchwald-Hartwig Amination',
    conditions: 'Pd catalyst, Ligand, Base',
  },
  stille: {
    smarts: 'Brc1ccccc1.CCCC[Sn](CCCC)(CCCC)c1ccccc1>>c1ccc(-c2ccccc2)cc1',
    label: 'Stille Coupling',
    conditions: 'Pd catalyst',
  },
  negishi: {
    smarts: 'Brc1ccccc1.[Zn](C)c1ccccc1>>c1ccc(-c2ccccc2)cc1',
    label: 'Negishi Coupling',
    conditions: 'Pd/Ni catalyst',
  },
  kumada: {
    smarts: 'Brc1ccccc1.[Mg](C)c1ccccc1>>c1ccc(-c2ccccc2)cc1',
    label: 'Kumada Coupling',
    conditions: 'Ni/Pd catalyst',
  },
  hiyama: {
    smarts: 'Brc1ccccc1.C[Si](C)(C)c1ccccc1>>c1ccc(-c2ccccc2)cc1',
    label: 'Hiyama Coupling',
    conditions: 'Pd catalyst, Fluoride source',
  },
};

export function registerChemistryRoutes(app: Express): void {
  app.get('/api/molecules', (_req: Request, res: Response) => {
    res.json({
      success: true,
      data: {},
      smiles: MOLECULES,
      count: 0,
      rdkit_available: false,
    });
  });

  app.get('/api/reactions', (_req: Request, res: Response) => {
    res.json({
      success: true,
      data: {},
      schemes: REACTION_SCHEMES,
      count: 0,
      rdkit_available: false,
    });
  });

  app.get('/api/reaction/:reactionKey', (req: Request, res: Response) => {
    const reactionKey = String(req.params.reactionKey || '');
    const rxn = REACTION_SCHEMES[reactionKey];
    if (!rxn) {
      res.status(404).json({ success: false, error: `Reaction '${reactionKey}' not found` });
      return;
    }
    res.status(503).json({
      success: false,
      error: 'RDKit diagram rendering is unavailable in Node.js runtime',
      label: rxn.label,
      conditions: rxn.conditions,
      smarts: rxn.smarts,
      rdkit_available: false,
    });
  });
}

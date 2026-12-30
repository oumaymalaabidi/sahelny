import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outputDir = path.join(root, 'samples');

const demo = {
  firstName: 'Ahmed',
  lastName: 'BEN ALI',
  cin: '12345678',
  phone: '+216 22 145 780',
  salaryNet: '3 500,000 TND',
  salaryGross: '4 200,000 TND',
  loanAmount: '20 000,000 TND',
  plate: '198 TUN 4521',
  vin: '1HGCM82633A004352',
  brand: 'Peugeot',
  model: '208',
  fiscalCv: '6',
  bonusClass: '4',
  cnamId: '98765432',
  employer: 'Sahelny Demo SARL',
  fiscalId: '1234567A',
  jobTitle: 'Développeur Full-Stack',
  contractStart: '01/02/2024',
};

function dateFR(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

async function createPdf(filename, title, subtitle, lines, footer) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.12, 0.18);
  const slate = rgb(0.28, 0.34, 0.42);
  const emerald = rgb(0.04, 0.5, 0.39);

  page.drawRectangle({
    x: 36,
    y: 36,
    width: 523,
    height: 770,
    borderColor: rgb(0.82, 0.86, 0.9),
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });
  page.drawRectangle({ x: 36, y: 744, width: 523, height: 62, color: rgb(0.04, 0.12, 0.23) });
  page.drawText('SAHELNY', { x: 58, y: 778, size: 18, font: bold, color: rgb(1, 1, 1) });
  page.drawText('Bancassurance Demo Document', { x: 58, y: 760, size: 9, font, color: rgb(0.76, 0.9, 0.87) });

  page.drawText(title, { x: 58, y: 700, size: 18, font: bold, color: black });
  page.drawText(subtitle, { x: 58, y: 680, size: 10, font, color: slate });
  page.drawLine({ start: { x: 58, y: 665 }, end: { x: 537, y: 665 }, thickness: 2, color: emerald });

  let y = 630;
  for (const line of lines) {
    if (line === '') {
      y -= 12;
      continue;
    }
    const [label, value] = line.includes(':') ? [line.slice(0, line.indexOf(':') + 1), line.slice(line.indexOf(':') + 1).trim()] : ['', line];
    if (label) {
      page.drawText(label, { x: 58, y, size: 11, font: bold, color: slate });
      page.drawText(value, { x: 205, y, size: 11, font, color: black });
    } else {
      page.drawText(line, { x: 58, y, size: 11, font, color: black });
    }
    y -= 26;
  }

  page.drawRectangle({ x: 58, y: 120, width: 479, height: 58, color: rgb(0.94, 0.99, 0.97) });
  page.drawText('Document generated for the Sahelny OCR demonstration.', { x: 72, y: 150, size: 9, font, color: slate });
  page.drawText(footer || 'Synthetic data only - no real customer information.', { x: 72, y: 134, size: 9, font, color: slate });
  page.drawText(`Reference: ${filename.replace('.pdf', '').toUpperCase()}`, { x: 58, y: 58, size: 8, font, color: slate });

  const bytes = await pdf.save();
  await fs.writeFile(path.join(outputDir, filename), bytes);
  console.log(`Created samples/${filename}`);
}

await fs.mkdir(outputDir, { recursive: true });

await createPdf(
  'fiche_paie_demo.pdf',
  'FICHE DE PAIE',
  `Bulletin de paie - ${dateFR(-5)}`,
  [
    `Employeur: ${demo.employer}`,
    `Salarié: ${demo.lastName} ${demo.firstName}`,
    `CIN: ${demo.cin}`,
    `Matricule: 0042`,
    `Période: ${dateFR(-5).slice(3)}`,
    '',
    `Salaire brut: ${demo.salaryGross}`,
    `Salaire net à payer: ${demo.salaryNet}`,
    `Date: ${dateFR(-5)}`,
  ],
  'Fiche de paie synthétique pour la démonstration OCR de Sahelny.',
);

await createPdf(
  'contrat_pret_demo.pdf',
  'CONTRAT DE PRET',
  'Offre de crédit personnel',
  [
    `Banque: Sahelny Banque`,
    `Emprunteur: ${demo.firstName} ${demo.lastName}`,
    `CIN: ${demo.cin}`,
    `Montant du prêt: ${demo.loanAmount}`,
    `Durée: 48 mois`,
    'Taux annuel: 9.5 %',
    `Date: ${dateFR(-7)}`,
    '',
    'Le présent contrat est un document de démonstration.',
  ],
  'Contrat de prêt synthétique pour la démonstration OCR de Sahelny.',
);

await createPdf(
  'carte_grise_demo.pdf',
  'CARTE GRISE',
  "Certificat d'immatriculation - Royaume de Tunisie",
  [
    `Titulaire: ${demo.firstName} ${demo.lastName}`,
    `CIN: ${demo.cin}`,
    `Matricule: ${demo.plate}`,
    `Numéro de châssis (VIN): ${demo.vin}`,
    `Marque: ${demo.brand}`,
    `Modèle: ${demo.model}`,
    `Puissance fiscale: ${demo.fiscalCv} CV`,
    `Date: ${dateFR(-400)}`,
  ],
  'Carte grise synthétique pour la démonstration OCR de Sahelny.',
);

await createPdf(
  'attestation_assurance_demo.pdf',
  "ATTESTATION D'ASSURANCE",
  'Assurance automobile - attestation précédente',
  [
    `Assuré: ${demo.firstName} ${demo.lastName}`,
    `CIN: ${demo.cin}`,
    `Immatriculation: ${demo.plate}`,
    `Bonus-Malus: Classe ${demo.bonusClass}`,
    `Validité: ${dateFR(90)}`,
    `Assureur: Sahelny Assurance`,
    `Date: ${dateFR(-30)}`,
  ],
  'Attestation synthétique pour la démonstration OCR de Sahelny.',
);

await createPdf(
  'cnam_attestation_demo.pdf',
  "CNAM - ATTESTATION D'AFFILIATION",
  'Couverture médicale - document de démonstration',
  [
    `Nom: ${demo.lastName} ${demo.firstName}`,
    `CIN: ${demo.cin}`,
    `Matricule social: ${demo.cnamId}`,
    `Date d'affiliation: ${dateFR(-900)}`,
    `Régime: Complémentaire CNAM`,
    `Date: ${dateFR(-10)}`,
  ],
  'Attestation CNAM synthétique pour la démonstration OCR de Sahelny.',
);

await createPdf(
  'contrat_travail_demo.pdf',
  'CONTRAT DE TRAVAIL',
  'Contrat à durée indéterminée - document de démonstration',
  [
    `Employeur: ${demo.employer}`,
    `Matricule fiscal: ${demo.fiscalId}`,
    `Employé: ${demo.firstName} ${demo.lastName}`,
    `CIN: ${demo.cin}`,
    `Poste: ${demo.jobTitle}`,
    `Date de début: ${demo.contractStart}`,
    `Salaire annuel brut: 42 000,000 TND`,
    `Date: ${dateFR(-500)}`,
  ],
  'Contrat de travail synthétique pour la démonstration OCR de Sahelny.',
);

console.log('Sample documents are ready in ./samples');

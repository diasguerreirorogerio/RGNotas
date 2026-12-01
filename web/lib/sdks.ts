// lib/sdks.ts
// Single source of truth for the official SDKs: the landing section and the docs page both read this.

export interface Sdk {
  /** Stable id, also the tab id on the landing page. */
  id: "node" | "python" | "go" | "php" | "ruby" | "rust" | "java" | "elixir" | "dotnet";
  /** Display name of the language. */
  name: string;
  /** The package as it is known in its registry. */
  pkg: string;
  /** The registry it is published to. */
  registry: string;
  /** One line to add the dependency. */
  install: string;
  /** GitHub repository name inside the corvo-technology organization. */
  repo: string;
  /** Issues an invoice, authenticating with the RGNOTAS_API_KEY environment variable. */
  snippet: string;
}

const SAMPLE = {
  company: "11222333000181",
  description: "Consultoria",
  amount: "450",
  date: "2026-10-16",
  key: "order-42",
};

export const SDKS: readonly Sdk[] = [
  {
    id: "node",
    name: "Node.js / TypeScript",
    pkg: "rgnotas-nfse-node",
    registry: "npm",
    install: "npm install rgnotas-nfse-node",
    repo: "rgnotas-nfse-node",
    snippet: `import { RGNotas } from "rgnotas-nfse-node";

const rgnotas = new RGNotas(); // reads RGNOTAS_API_KEY

const { data: invoice, error } = await rgnotas.invoices.create(
  {
    companyTaxId: "${SAMPLE.company}",
    service: { description: "${SAMPLE.description}" },
    amount: ${SAMPLE.amount},
    competenceDate: "${SAMPLE.date}",
  },
  { idempotencyKey: "${SAMPLE.key}" },
);`,
  },
  {
    id: "python",
    name: "Python",
    pkg: "rgnotas-nfse",
    registry: "PyPI",
    install: "pip install rgnotas-nfse",
    repo: "rgnotas-nfse-python",
    snippet: `from rgnotas_nfse import RGNotas

async with RGNotas() as rgnotas:  # reads RGNOTAS_API_KEY
    invoice, error = await rgnotas.invoices.create(
        {
            "companyTaxId": "${SAMPLE.company}",
            "service": {"description": "${SAMPLE.description}"},
            "amount": ${SAMPLE.amount},
            "competenceDate": "${SAMPLE.date}",
        },
        idempotency_key="${SAMPLE.key}",
    )`,
  },
  {
    id: "go",
    name: "Go",
    pkg: "github.com/corvo-technology/rgnotas-nfse-go",
    registry: "Go modules",
    install: "go get github.com/corvo-technology/rgnotas-nfse-go",
    repo: "rgnotas-nfse-go",
    snippet: `client := rgnotasnfse.NewClient(rgnotasnfse.Options{}) // reads RGNOTAS_API_KEY

invoice, err := client.Invoices.Create(ctx, rgnotasnfse.InvoiceCreateParams{
	CompanyTaxID:   "${SAMPLE.company}",
	Service:        rgnotasnfse.InvoiceServiceInput{Description: "${SAMPLE.description}"},
	Amount:         ${SAMPLE.amount},
	CompetenceDate: "${SAMPLE.date}",
}, "${SAMPLE.key}")`,
  },
  {
    id: "php",
    name: "PHP",
    pkg: "corvo-technology/rgnotas-nfse",
    registry: "Packagist",
    install: "composer require corvo-technology/rgnotas-nfse",
    repo: "rgnotas-nfse-php",
    snippet: `$rgnotas = new \\RGNotasNfse\\Client(); // reads RGNOTAS_API_KEY

$result = $rgnotas->invoices->create([
    'companyTaxId' => '${SAMPLE.company}',
    'service' => ['description' => '${SAMPLE.description}'],
    'amount' => ${SAMPLE.amount},
    'competenceDate' => '${SAMPLE.date}',
], idempotencyKey: '${SAMPLE.key}');`,
  },
  {
    id: "ruby",
    name: "Ruby",
    pkg: "rgnotas-nfse",
    registry: "RubyGems",
    install: "gem install rgnotas-nfse",
    repo: "rgnotas-nfse-ruby",
    snippet: `client = RGNotasNfse::Client.new # reads RGNOTAS_API_KEY

invoice, error = client.invoices.create(
  {
    companyTaxId: "${SAMPLE.company}",
    service: { description: "${SAMPLE.description}" },
    amount: ${SAMPLE.amount},
    competenceDate: "${SAMPLE.date}"
  },
  idempotency_key: "${SAMPLE.key}"
)`,
  },
  {
    id: "rust",
    name: "Rust",
    pkg: "rgnotas-nfse",
    registry: "crates.io",
    install: "cargo add rgnotas-nfse",
    repo: "rgnotas-nfse-rust",
    snippet: `let rgnotas = RGNotas::from_env()?; // reads RGNOTAS_API_KEY

let invoice = rgnotas
    .invoices()
    .create(
        &InvoiceCreateParams {
            company_tax_id: Some("${SAMPLE.company}".into()),
            service: InvoiceServiceInput {
                description: Some("${SAMPLE.description}".into()),
                ..Default::default()
            },
            amount: ${SAMPLE.amount}.0,
            competence_date: "${SAMPLE.date}".into(),
            ..Default::default()
        },
        Some("${SAMPLE.key}"),
    )
    .await?;`,
  },
  {
    id: "java",
    name: "Java",
    pkg: "tech.rgnotas:rgnotas-nfse",
    registry: "Maven Central",
    install: 'implementation("tech.rgnotas:rgnotas-nfse:0.1.1")',
    repo: "rgnotas-nfse-java",
    snippet: `RGNotas rgnotas = RGNotas.builder().build(); // reads RGNOTAS_API_KEY

InvoiceCreateParams params = InvoiceCreateParams.of(
        null,
        InvoiceCreateParams.Service.ofDescription("${SAMPLE.description}"),
        ${SAMPLE.amount}.0,
        "${SAMPLE.date}")
    .withCompanyTaxId("${SAMPLE.company}");

Result<Invoice> invoice = rgnotas.invoices().create(params, "${SAMPLE.key}").join();`,
  },
  {
    id: "elixir",
    name: "Elixir",
    pkg: "rgnotas_nfse",
    registry: "Hex",
    install: '{:rgnotas_nfse, "~> 0.1.1"}',
    repo: "rgnotas-nfse-elixir",
    snippet: `client = RGNotasNfse.new() # reads RGNOTAS_API_KEY

{:ok, invoice} =
  RGNotasNfse.Resources.Invoices.create(
    client,
    %{
      "companyTaxId" => "${SAMPLE.company}",
      "service" => %{"description" => "${SAMPLE.description}"},
      "amount" => ${SAMPLE.amount},
      "competenceDate" => "${SAMPLE.date}"
    },
    idempotency_key: "${SAMPLE.key}"
  )`,
  },
  {
    id: "dotnet",
    name: ".NET",
    pkg: "RGNotas.Nfse",
    registry: "NuGet",
    install: "dotnet add package RGNotas.Nfse",
    repo: "rgnotas-nfse-dotnet",
    snippet: `using var client = new RGNotasClient(); // reads RGNOTAS_API_KEY

var invoice = await client.Invoices.CreateAsync(
    new InvoiceCreateParams
    {
        CompanyTaxId = "${SAMPLE.company}",
        Service = new InvoiceServiceInput { Description = "${SAMPLE.description}" },
        Amount = ${SAMPLE.amount}m,
        CompetenceDate = "${SAMPLE.date}",
    },
    idempotencyKey: "${SAMPLE.key}");`,
  },
];

export const SDK_ORG_URL = "https://github.com/corvo-technology";

export function sdkRepoUrl(sdk: Sdk): string {
  return `${SDK_ORG_URL}/${sdk.repo}`;
}

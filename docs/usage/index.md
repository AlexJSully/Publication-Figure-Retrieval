# Usage Guide

## Quick Start

This guide provides step-by-step instructions for using the Publication Figure Retrieval Tool, from basic installation to advanced configuration options.

## Prerequisites

Before you begin, ensure your system meets the following requirements:

- **Node.js**: Version 26 or higher
- **RAM**: Minimum 4GB available
- **Internet**: Stable connection with 7+ Mbps download speed

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/AlexJSully/Publication-Figure-Retrieval.git
cd Publication-Figure-Retrieval
```

### 2. Install Dependencies

```bash
# Install all dependencies
npm ci
```

### 3. Verify Installation

```bash
# Run tests to verify everything is working
npm test

# Validate
npm run validate

# Build the project
npm run build
```

Expect no errors.

## Basic Usage

### Running the Tool

```bash
# Start the figure retrieval process
npm run start
```

The tool will:

1. **Load species configuration** from [`src/data/species.json`](../../src/data/species.json)
2. **Initialize rate limiting** (3 requests/second without API key)
3. **Process each species** sequentially
4. **Download article images** from the PMC Cloud Service into `build/output/[species]/[pmcid]/`, writing only images that match the MD5 digest in the article metadata (see [`src/processor/downloadFigures.ts`](../../src/processor/downloadFigures.ts) and [`src/processor/downloadArticleImages.ts`](../../src/processor/downloadArticleImages.ts))
5. **Cache progress** for resume capability, recording only articles that were handled so failed articles are retried on the next run

### Example Output

```bash
Searching articles for the species: Arabidopsis_thaliana...
Fetching Arabidopsis thaliana article details for batch 1-50...
Processing article PMC ID: PMC123456
Fetching metadata for PMC123456...
Downloaded image: figure1.jpg
Downloaded image: figure2.png
Successfully downloaded 2 images for PMC123456.
Successfully processed article images for PMC123456
```

## Configuration Options

### Environment Variables

Create a `.env` file in the project root:

```bash
# Optional: NCBI API key for faster processing
NCBI_API_KEY=your_api_key_here
```

`npm run start` loads this file when it exists. A variable already set in the shell takes precedence.

### API Key Configuration

#### Getting an NCBI API Key

1. Visit [NCBI API Key Registration](https://ncbiinsights.ncbi.nlm.nih.gov/2017/11/02/new-api-keys-for-the-e-utilities/)
2. Follow the registration process
3. Add your key to `.env` file

#### Benefits of Using an API Key

| Feature                | Without API Key   | With API Key       |
| ---------------------- | ----------------- | ------------------ |
| Rate Limit             | 3 requests/second | 10 requests/second |
| Processing Speed       | ~3x slower        | ~3x faster         |
| Large Dataset Handling | Limited           | Better performance |

### Species Configuration

Edit `src/data/species.json` to customize which species to process. Each key is the search term; the aliases are not searched:

```json
{
	"Arabidopsis_thaliana": {
		"alias": ["Arabidopsis thaliana", "Mouse-ear cress", "Thale cress"]
	},
	"Cannabis_sativa": {
		"alias": ["Cannabis sativa", "Hemp", "Marijuana"]
	},
	"Custom_species": {
		"alias": ["Scientific name", "Common name 1", "Common name 2"]
	}
}
```

## Common Use Cases

### 1. Download Figures for Specific Species

**Scenario**: You need figures for a particular research organism.

```bash
# Edit src/data/species.json to include only your target species
{
  "Homo_sapiens": {
    "alias": ["Homo sapiens", "Human", "Humans"]
  }
}

# Run the tool
npm run start
```

**Expected Results**:

```text
build/output/
└── Homo_sapiens/
    ├── PMC123456/
    │   ├── figure1.jpg
    │   └── figure2.png
    └── PMC789012/
        └── figure1.jpg
```

### 2. Resume Interrupted Downloads

**Scenario**: The process was interrupted and you want to continue.

```bash
# Simply run the tool again - it will resume automatically
npm run start
```

The tool automatically:

- Reads each species' cache file (`build/output/cache/[species].json`)
- Skips PMC IDs already processed for that species
- Continues from where it left off
- Retries articles that failed on an earlier run, since only handled articles are cached

### 3. Process Large Species Lists

**Scenario**: You want to download figures for many species (research dataset creation).

```bash
# The tool processes species sequentially to respect API limits
# At the rates below, a species with 100,000 articles takes more than a day
npm run start

# Monitor progress in real-time
tail -f output.log  # If you redirect output to a log file
```

**Performance Estimation**:

- Without API key: ~1,000 articles per hour
- With API key: ~3,000 articles per hour
- Varies based on number of figures per article

## Workflow Examples

### Research Dataset Creation

```mermaid
graph TD
    accTitle: Research Dataset Creation Workflow
    accDescr: A researcher defines a research question, selects target species, edits species.json, configures an API key, runs the tool, monitors progress, verifies downloads, and analyzes the resulting figures.

    A[Define Research Question] --> B[Select Target Species]
    B --> C[Edit species.json]
    C --> D[Configure API Key]
    D --> E[Run Tool]
    E --> F[Monitor Progress]
    F --> G[Verify Downloads]
    G --> H[Analyze Figures]
```

**Step-by-step**:

1. **Plan your research**: Determine which species are relevant
2. **Configure species list**: Edit `src/data/species.json`
3. **Set up environment**: Add API key to `.env`
4. **Start processing**: Run `npm run start`
5. **Monitor progress**: Watch console output
6. **Verify results**: Check `build/output/` directory structure
7. **Analyze data**: Use downloaded figures for research

### Comparative Analysis Workflow

```mermaid
sequenceDiagram
    accTitle: Comparative Analysis Workflow
    accDescr: A researcher configures target species and the tool searches PMC for articles. PMC returns article lists, the tool downloads figures from the PMC Cloud Service, and the PMC Cloud Service returns figure files. The tool hands the researcher an organized figure dataset, which the researcher loads into analysis software to obtain comparative results.

    participant R as Researcher
    participant T as Tool
    participant PMC as PMC Database
    participant Cloud as PMC Cloud Service
    participant A as Analysis Software

    R->>T: Configure target species
    T->>PMC: Search for articles
    PMC-->>T: Return article lists
    T->>Cloud: Download figures
    Cloud-->>T: Figure files
    T-->>R: Organized figure dataset
    R->>A: Load figures for analysis
    A-->>R: Comparative results
```

### Batch Processing Workflow

For processing multiple research projects:

```bash
#!/bin/bash
# batch_process.sh

# Project 1: Plant species
echo "Processing plant species..."
cp configs/plant_species.json src/data/species.json
npm run start
mv build/output build/output_plants

# Project 2: Animal species
echo "Processing animal species..."
cp configs/animal_species.json src/data/species.json
npm run start
mv build/output build/output_animals

echo "Batch processing complete!"
```

## Performance Optimization

### Memory Management

Images are downloaded one at a time, so memory use does not grow with the number of figures. The found and cached PMC IDs of the current species are held in memory.

### Storage Considerations

```bash
# Estimate storage requirements
# Typical figure: 100KB - 2MB
# 1000 articles × 2 figures × 500KB = ~1GB

# Monitor disk space during processing
df -h build/output/
```

## Monitoring and Troubleshooting

### Progress Monitoring

```bash
# Count articles with at least one downloaded image (an article's folder is created when its first image is written)
find build/output -name "PMC*" -type d | wc -l

# Count downloaded figures
find build/output -name "*.jpg" -o -name "*.png" | wc -l

# Count handled articles per species
jq length build/output/cache/*.json
```

## Next Steps

- [API Documentation](./api/index.md) - Detailed function and module references
- [Contributing](../../CONTRIBUTING.md) - How to extend and modify the tool
- [FAQ](../faq.md) - Common questions and advanced troubleshooting

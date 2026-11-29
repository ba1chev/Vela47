# Chunking

The RAG agent searches and cites chunks, not whole documents, so how a document is cut decides what a search can find. A chunk that mixes two topics matches both weakly, and a topic split across two chunks is never found whole. The semantic chunker therefore cuts where the topic changes, and chooses all the cuts of a document together rather than one at a time.

It runs once per document, at upload, inside `RagIndexer`, in five steps:

1. Split the text into sentences.
2. Embed every sentence.
3. Price every possible cut and every possible extension of a chunk.
4. Choose the cheapest set of cuts that keeps every chunk within its length limits, with an A* search.
5. Slice the text at those cuts.

Every chunk is a verbatim slice of the document, and chunks do not overlap.

## Sentences

The text is split after `.`, `!`, `?` or `…` followed by whitespace, and at every line break. Each sentence keeps its trailing whitespace, so the sentences laid end to end are the document again, and a blank line between two of them is still visible as a paragraph break. A sentence longer than 800 characters is split at its last space before the limit, so no single sentence can make a chunk too long.

## Embedding the sentences

All sentences are embedded in batches with the same model that later embeds the chunks, and each vector is scaled to unit length, so the dot product of two vectors is their cosine similarity. Sums of these vectors are what the costs below compare.

## Pricing a cut

A cut before sentence $g$ is cheap where the topic changes, measured as in TextTiling (Hearst). The $K$ sentences on either side of the gap form two windows, and their similarity is the cosine of their summed vectors:

$$
\mathrm{sim}(g) = \cos\Big(\sum_{j=g-K}^{g-1} v_j,\ \sum_{j=g}^{g+K-1} v_j\Big)
$$

A low similarity alone is not enough, since some documents are uniformly loose. What matters is how far the similarity dips below the peaks around it. From $g$ the search climbs left and right while the similarity keeps rising, to the peaks $p_l$ and $p_r$, and the depth of the gap is:

$$
\mathrm{depth}(g) = \min\big(1,\ \mathrm{sim}(p_l) + \mathrm{sim}(p_r) - 2\,\mathrm{sim}(g)\big)
$$

The cost of cutting there is a fixed fee plus the part of the depth that is missing, less a discount when the sentence before the gap ends a paragraph:

$$
\mathrm{cut}(g) = \max\big(0,\ w_{cut}\,(1 - \mathrm{depth}(g)) + \mathrm{fee} - [\text{paragraph break}]\cdot\mathrm{discount}\big)
$$

The fee is what keeps the search from cutting everywhere: a cut has to save more than it costs.

## Pricing an extension

Adding sentence $i$ to a chunk that starts at sentence $s$ is cheap when the sentence is on the chunk's topic. Let $S_{s..i}$ be the sum of the unit vectors of sentences $s$ to $i$. A sentence on the same topic as the chunk lengthens that sum by nearly 1, one on another topic by much less:

$$
\mathrm{gain}(s, i) = \lVert S_{s..i} \rVert - \lVert S_{s..i-1} \rVert
\qquad
\mathrm{extend}(s, i) = \max\big(0,\ w_{ext}\,(1 - \mathrm{gain}(s, i))\big)
$$

Extensions are priced only while the chunk would still fit in 800 characters, so the number of pairs stays proportional to the length of the document.

## Choosing the cuts

A greedy pass that cuts at every cheap gap ignores what each cut does to the chunks around it. The search instead finds the cheapest segmentation of the whole document. Its states are pairs $(i, s)$: the next sentence to place and the sentence the current chunk starts at. From each state there are at most two moves:

- **Extend**: add sentence $i$ to the current chunk, at cost $\mathrm{extend}(s, i)$, allowed while the chunk stays within 800 characters.
- **Cut**: start a new chunk at sentence $i$, at cost $\mathrm{cut}(i)$. Allowed when the current chunk has at least 200 characters and at least 200 characters of text remain, and forced when sentence $i$ would not fit.

The search ends when every sentence is placed. Its heuristic is the fewest cuts the remaining characters still need, times the cheapest cut in the document:

$$
h(i, c) = \Big\lceil \frac{\max(0,\ \mathrm{remaining}(i) - (800 - c))}{800} \Big\rceil \cdot \min_g \mathrm{cut}(g)
$$

where $c$ is the length of the current chunk. Every remaining chunk boundary costs at least the cheapest cut, so the heuristic never overestimates, and it is consistent, so every state is expanded once and the segmentation found is the cheapest allowed one. A unit test checks it against brute force.

A chunk is shorter than 200 characters only when the next sentence would not fit into it, and never longer than 800.

## Parameters

| Parameter | Default | Meaning |
|---|---|---|
| `window_sentences` ($K$) | 3 | Sentences on each side of a gap |
| `min_chars` | 200 | Shortest chunk, unless the next sentence does not fit |
| `chunk_chars` | 800 | Longest chunk, and longest sentence before it is split |
| `cut_weight` ($w_{cut}$) | 1.0 | Weight of the missing depth in a cut |
| `cut_fee` | 1.2 | Fixed cost of every cut |
| `paragraph_discount` | 0.8 | Taken off a cut at a paragraph break |
| `extend_weight` ($w_{ext}$) | 1.0 | Weight of the missing gain in an extension |

## Measured results

On 80 documents stitched from four random sections of the project's technical documentation each, about 12.8 chunks per document:

| Chunker | Chunks starting at a section boundary | Chunks crossing a boundary |
|---|---|---|
| Semantic (A* over these costs) | 79–81% | 4.7–5.2% |
| Recursive, 800 characters, no overlap | 62–66% | 8.4–9.3% |
| Greedy pass over the same costs | 14–18% | |
| A* without embeddings (paragraph breaks only) | 50–53% | |

Most of the gain comes from the extension cost; the depth term adds little on this corpus. Retrieval recall over chunks cut this way is measured in [retrieval](retrieval.md#measured); how another chunker would change it has not been measured yet.

The price is a second embedding pass at upload. A 63 KB document of 700 sentences takes about 15 s more to index in development, against about 4 s for its chunks, while the search itself takes 0.2 s.

## Code

| File | Class |
|---|---|
| `app/intelligence/agents/rag_agent/rag_chunkers/rag_chunker_semantic.py` | `RagChunkerSemantic`: splits the sentences and slices the chunks |
| `app/intelligence/agents/rag_agent/rag_chunkers/rag_semantic_scoring/rag_semantic_scoring_text_tiling.py` | `RagSemanticScoringTextTiling`: embeds the sentences and prices cuts and extensions |
| `app/intelligence/agents/rag_agent/rag_chunkers/rag_chunk_search/rag_chunk_search_a_star.py` | `RagChunkSearchAStar`: chooses the cuts |
| `app/server/builders/rag_indexer_builder/rag_indexer_builder.py` | `build_rag_indexer`: makes the semantic chunker the default |

The scoring and the search are each built by a factory from their type (`RagSemanticScoringType`, `RagChunkSearchType`), so another way of pricing or searching is a new class and a registry entry. `RagChunkerRecursive` (paragraphs, then lines, sentences and words, with overlap) and `RagChunkerFixed` (constant-width windows) remain available through the chunker factory.

Tests: `tests/unit/agents/rag_agent/test_rag_chunkers.py`, `test_rag_semantic_scoring.py` and `test_rag_chunk_search.py`.

## Trace

The trace of an upload shows the chunking as a layer of its own. It holds the sentences with their lengths, the sentence embeddings, the similarity, depth and cut cost of every gap with the paragraph breaks, a summary of the extension costs, and the A* search with the states it expanded and pushed, its widest frontier, the total cost and the sentences it chose to start chunks at.

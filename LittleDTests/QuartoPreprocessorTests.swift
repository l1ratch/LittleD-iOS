import Testing
@testable import LittleD

@Suite("QuartoPreprocessor")
struct QuartoPreprocessorTests {
    // MARK: Front matter

    @Test("Scalar, quoted and inline list front matter")
    func parsesScalarFrontMatter() {
        let source = """
        ---
        title: "Мой отчёт"
        date: 2026-02-14
        draft: false
        tags: [quarto, отчёт]
        categories:
          - demo
          - docs
        ---

        # Заголовок
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.frontMatter.fields["title"] == "Мой отчёт")
        #expect(output.frontMatter.fields["date"] == "2026-02-14")
        #expect(output.frontMatter.fields["draft"] == "false")
        #expect(output.frontMatter.tags == ["quarto", "отчёт"])
        #expect(output.frontMatter.categories == ["demo", "docs"])
        #expect(output.markdown == "# Заголовок")
        #expect(output.warnings.isEmpty)
    }

    @Test("Block list of authors and quoted values")
    func parsesAuthorList() {
        let source = """
        ---
        title: 'Отчёт'
        author:
          - "Анна Петрова"
          - "Борис Иванов"
        ---
        Текст
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.frontMatter.title == "Отчёт")
        #expect(output.frontMatter.author == "Анна Петрова, Борис Иванов")
        #expect(output.markdown == "Текст")
    }

    @Test("Unclosed front matter stays in the body and warns")
    func unclosedFrontMatter() {
        let source = """
        ---
        title: Без конца

        Тело
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.frontMatter.isEmpty)
        #expect(output.markdown.contains("title: Без конца"))
        #expect(output.warnings.count == 1)
    }

    @Test("Markdown front matter is extracted but Quarto syntax is untouched")
    func markdownKeepsQuartoSyntax() {
        let source = """
        ---
        title: Markdown
        ---

        ::: {.callout-note}
        Текст
        :::

        ```{python}
        #| echo: false
        print("hi")
        ```
        """

        let output = QuartoPreprocessor.preprocess(source, format: .markdown)

        #expect(output.frontMatter.title == "Markdown")
        #expect(output.markdown.contains("::: {.callout-note}"))
        #expect(output.markdown.contains("```{python}"))
        #expect(output.markdown.contains("#| echo: false"))
    }

    @Test("HTML is not preprocessed")
    func htmlIsUntouched() {
        let source = """
        ---
        title: HTML
        ---
        <h1>Привет</h1>
        """

        let output = QuartoPreprocessor.preprocess(source, format: .html)

        #expect(output.frontMatter.isEmpty)
        #expect(output.markdown == source)
    }

    // MARK: Callouts

    @Test("Quarto callout becomes a GitHub alert blockquote")
    func convertsCallout() {
        let source = """
        ::: {.callout-note}
        ## Зачем нужен препроцессор

        Markdown-парсер не знает про Quarto.
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        > [!NOTE]
        > ## Зачем нужен препроцессор
        >
        > Markdown-парсер не знает про Quarto.
        """)
        #expect(output.warnings.isEmpty)
    }

    @Test("Callout title attribute is carried over")
    func convertsCalloutTitle() {
        let source = """
        ::: {.callout-warning title="Проверьте ссылки"}
        Текст
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        > [!WARNING] Проверьте ссылки
        > Текст
        """)
    }

    @Test("Unsupported callout types fall back to note")
    func calloutFallback() {
        let source = """
        ::: {.callout-unknown}
        Текст
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown.hasPrefix("> [!NOTE]"))
    }

    @Test("Nested callouts stay nested")
    func nestedCallouts() {
        let source = """
        ::: {.callout-note}
        Внешний
        ::: {.callout-tip}
        Внутренний
        :::
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        > [!NOTE]
        > Внешний
        > > [!TIP]
        > > Внутренний
        """)
    }

    @Test("Unknown fenced divs are unwrapped")
    func unwrapsUnknownDiv() {
        let source = """
        ::: {.columns}
        Первый
        Второй
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        Первый
        Второй
        """)
    }

    @Test("Unclosed callout reports a warning")
    func unclosedCallout() {
        let source = """
        ::: {.callout-note}
        Текст без конца
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.warnings == ["Незакрытый callout в конце документа."])
    }

    // MARK: Executable chunks

    @Test("Python chunk becomes a fenced code block without options")
    func convertsPythonChunk() {
        let source = """
        ```{python}
        #| label: load-data
        #| echo: true
        #| warning: false
        import pandas as pd
        frame = pd.read_csv("measurements.csv")
        ```
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        ```python
        import pandas as pd
        frame = pd.read_csv("measurements.csv")
        ```
        """)
    }

    @Test("Chunk attributes are reduced to the language")
    func convertsChunkAttributes() {
        let source = """
        ```{r, echo=false, fig-cap="График"}
        plot(x, y)
        ```
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown.hasPrefix("```r\n"))
        #expect(output.markdown.contains("plot(x, y)"))
    }

    @Test("Options in a plain code fence are preserved")
    func keepsOptionsOutsideChunks() {
        let source = """
        ```text
        #| keep me
        ```

        ```{python}
        #| drop me
        x = 1
        ```
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown.contains("#| keep me"))
        #expect(!output.markdown.contains("#| drop me"))
    }

    @Test("Chunk fences are not confused with text inside callouts")
    func chunkInsideCallout() {
        let source = """
        ::: {.callout-tip}
        ```{python}
        #| label: inside
        print("x")
        ```
        :::
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == """
        > [!TIP]
        > ```python
        > print("x")
        > ```
        """)
    }

    // MARK: Pass-through content

    @Test("Math, tables and task lists are left alone")
    func keepsMathAndTables() {
        let source = """
        | A | B |
        | --- | --- |
        | 1 | 2 |

        $$
        \\sigma = \\sqrt{\\frac{1}{N}\\sum x_i}
        $$

        - [x] готово
        """

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.markdown == source)
    }

    @Test("CRLF and a BOM are normalized")
    func normalizesLineEndings() {
        let source = "\u{FEFF}---\r\ntitle: Тест\r\n---\r\n\r\nТело"

        let output = QuartoPreprocessor.preprocess(source, format: .quarto)

        #expect(output.frontMatter.title == "Тест")
        #expect(output.markdown == "Тело")
    }
}

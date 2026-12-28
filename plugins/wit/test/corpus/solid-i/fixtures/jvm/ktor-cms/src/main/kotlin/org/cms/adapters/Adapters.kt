package org.cms.adapters

import org.cms.ports.Clock
import org.cms.ports.ImageService
import org.cms.ports.Mailer
import org.cms.ports.MarkdownRenderer
import org.cms.ports.Page
import org.cms.ports.PageRepository
import org.cms.ports.Search
import org.cms.ports.SlugGenerator
import org.commonmark.parser.Parser
import org.commonmark.renderer.html.HtmlRenderer
import org.jetbrains.exposed.sql.Database
import java.time.Instant
import java.time.ZoneId

class ExposedPageRepository(private val db: Database) : PageRepository {
    override fun findById(id: String): Page? = PagesTable.select(db, id)

    override fun findAll(): List<Page> = PagesTable.selectAll(db)

    override fun save(entity: Page): Page {
        PagesTable.upsert(db, entity)
        return entity
    }

    override fun deleteById(id: String) {
        PagesTable.delete(db, id)
    }

    override fun findPublished(): List<Page> = findAll().filter { it.published }
}

class StaticPageRepository(pages: List<Page>) : PageRepository {
    private val bySlug = pages.associateBy { it.slug }

    override fun findById(id: String): Page? = bySlug[id]

    override fun findAll(): List<Page> = bySlug.values.toList()

    override fun save(entity: Page): Page = throw UnsupportedOperationException("static site")

    override fun deleteById(id: String): Unit = throw UnsupportedOperationException("static site")

    override fun findPublished(): List<Page> = findAll()
}

object SystemClock : Clock {
    override fun now(): Instant = Instant.now()

    override fun zone(): String = TODO("read the server zone")
}

class FixedClock(private val at: Instant, private val zoneId: ZoneId) : Clock {
    override fun now(): Instant = at
    override fun zone(): String = zoneId.id
}

class CommonMarkRenderer : MarkdownRenderer {
    private val parser = Parser.builder().build()
    private val html = HtmlRenderer.builder().build()

    override fun toHtml(markdown: String): String = html.render(parser.parse(markdown))

    override fun toPlainText(markdown: String): String = toHtml(markdown).replace(Regex("<[^>]+>"), "")

    override fun tableOfContents(markdown: String): List<String> =
        markdown.lines().filter { it.startsWith("#") }.map { it.trimStart('#', ' ') }
}

class PlainRenderer : MarkdownRenderer {
    override fun toHtml(markdown: String): String = "<pre>" + markdown.replace("<", "&lt;") + "</pre>"

    override fun toPlainText(markdown: String): String = markdown

    override fun tableOfContents(markdown: String): List<String> {
        throw UnsupportedOperationException()
    }
}

open class S3ImageService(private val bucket: String, private val s3: S3) : ImageService {
    override fun upload(name: String, bytes: ByteArray): String {
        s3.put(bucket, name, bytes)
        return "https://$bucket.s3.amazonaws.com/$name"
    }

    override fun resize(id: String, width: Int): String = TODO("use the image lambda")

    override fun delete(id: String) {
        s3.delete(bucket, id)
    }
}

class LuceneSearch(private val index: LuceneIndex) : Search {
    override fun index(page: Page) = index.add(page.slug, page.title + " " + page.html)
    override fun query(text: String): List<String> = index.search(text, 20)
    override fun suggest(prefix: String): List<String> = index.prefix(prefix, 10)
    override fun drop() = index.clear()
}

class SqlLikeSearch(private val repo: PageRepository) : Search {
    override fun index(page: Page) {
    }

    override fun query(text: String): List<String> =
        repo.findPublished().filter { text.lowercase() in it.html.lowercase() }.map { it.slug }

    override fun suggest(prefix: String): List<String> = throw NotImplementedError("no prefix index")

    override fun drop() {
    }
}

val kebabSlugs = SlugGenerator { title -> title.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-') }

class SmtpMailer(private val host: String) : Mailer {
    override fun send(to: String, subject: String, html: String) {
        Smtp.connect(host).use { it.send(to, subject, html) }
    }

    override fun sendTemplate(to: String, template: String, vars: Map<String, String>) {
        TODO()
    }
}

class LogMailer : Mailer {
    override fun send(to: String, subject: String, html: String) = println("mail $to: $subject")
    override fun sendTemplate(to: String, template: String, vars: Map<String, String>) = println("mail $to: $template $vars")
}

interface S3 {
    fun put(bucket: String, key: String, bytes: ByteArray)
    fun delete(bucket: String, key: String)
}

interface LuceneIndex {
    fun add(id: String, text: String)
    fun search(text: String, n: Int): List<String>
    fun prefix(p: String, n: Int): List<String>
    fun clear()
}

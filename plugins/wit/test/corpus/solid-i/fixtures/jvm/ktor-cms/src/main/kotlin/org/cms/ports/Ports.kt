package org.cms.ports

import java.time.Instant

data class Page(val slug: String, val title: String, val html: String, val published: Boolean)

interface Repository<T, ID> {
    fun findById(id: ID): T?
    fun findAll(): List<T>
    fun save(entity: T): T
    fun deleteById(id: ID)
}

interface PageRepository : Repository<Page, String> {
    fun findPublished(): List<Page>
}

interface Clock {
    fun now(): Instant
    fun zone(): String
}

interface MarkdownRenderer {
    fun toHtml(markdown: String): String
    fun toPlainText(markdown: String): String
    fun tableOfContents(markdown: String): List<String>
}

interface ImageService {
    fun upload(name: String, bytes: ByteArray): String
    fun resize(id: String, width: Int): String
    fun delete(id: String)
}

interface Search {
    fun index(page: Page)
    fun query(text: String): List<String>
    fun suggest(prefix: String): List<String>
    fun drop()
}

fun interface SlugGenerator {
    fun slugOf(title: String): String
}

interface Mailer {
    fun send(to: String, subject: String, html: String)
    fun sendTemplate(to: String, template: String, vars: Map<String, String>)
}

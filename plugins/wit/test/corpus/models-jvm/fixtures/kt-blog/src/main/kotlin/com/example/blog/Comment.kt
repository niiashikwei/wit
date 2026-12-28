package com.example.blog

import jakarta.persistence.Entity
import jakarta.persistence.FetchType
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.JoinColumn
import jakarta.persistence.ManyToOne
import jakarta.persistence.Table
import jakarta.persistence.Transient
import org.slf4j.LoggerFactory

@Entity
@Table(name = "comments")
class Comment(
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "article_id", nullable = false)
    val article: Article,
    val body: String,
    author: User,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null

    @ManyToOne
    @JoinColumn(name = "author_id")
    var author: User = author

    var likes: Int = 0

    @delegate:Transient
    val excerpt by lazy { body.take(80) }

    lateinit var moderatedBy: String

    fun like() {
        likes++
    }

    companion object {
        const val MAX_BODY = 10_000
        private val log = LoggerFactory.getLogger(Comment::class.java)
    }
}

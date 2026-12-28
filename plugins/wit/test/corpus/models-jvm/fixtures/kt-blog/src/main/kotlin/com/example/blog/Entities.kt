package com.example.blog

import jakarta.persistence.*
import java.time.LocalDateTime

@Entity
class Article(
    var title: String,
    var headline: String,
    @Column(columnDefinition = "TEXT")
    var content: String,
    @ManyToOne var author: User,
    var slug: String = title.toSlug(),
    @Column(name = "added_at")
    var addedAt: LocalDateTime = LocalDateTime.now(),
    @Id @GeneratedValue var id: Long? = null,
)

@Entity
@Table(name = "users")
class User(
    var login: String,
    @Column(name = "first_name") var firstname: String,
    @Column(name = "last_name") var lastname: String,
    var description: String? = null,
    @Id @GeneratedValue var id: Long? = null,
) {
    @Transient
    val displayName: String = "$firstname $lastname"

    val initials: String
        get() = "${firstname.first()}${lastname.first()}"

    @OneToMany(mappedBy = "author")
    val articles: MutableList<Article> = mutableListOf()
}

package giftcard.query

import org.springframework.data.jpa.repository.JpaRepository

interface CardSummaryRepository : JpaRepository<CardSummary, String>

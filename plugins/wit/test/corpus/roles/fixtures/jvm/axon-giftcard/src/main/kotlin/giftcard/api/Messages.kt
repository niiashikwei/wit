package giftcard.command

data class IssueCmd(val id: String, val amount: Int)

data class IssuedEvt(val id: String, val amount: Int)

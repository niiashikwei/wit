package com.acme.zoo

open class Rectangle(open var width: Int, open var height: Int) {
    open fun resize(width: Int, height: Int) {
        this.width = width
        this.height = height
    }

    open fun area(): Int = width * height
}

class Square(side: Int) : Rectangle(side, side) {
    override fun resize(width: Int, height: Int) {
        TODO("a square resizes by one side")
    }
}

abstract class Animal {
    abstract fun speak(): String

    open fun sleep() {
        TODO("each animal sleeps its own way")
    }
}

class Cat : Animal() {
    override fun speak(): String = TODO()

    override fun sleep() {}
}

package com.acme.zoo

open class Bird(val name: String) {
    var altitude = 0
        private set

    open fun fly() {
        altitude += 10
    }

    open fun land() {
        altitude = 0
    }

    open fun sing(): String = "$name sings"
}

class Penguin : Bird("penguin") {
    override fun fly() {
        throw UnsupportedOperationException("penguins can't fly")
    }

    override fun land() = throw UnsupportedOperationException("penguins never take off")
}

class Ostrich : Bird("ostrich") {
    override fun fly() {}
}

class Kiwi : Bird("kiwi") {
    override fun sing(): String = TODO("record a kiwi")
}

class Parrot : Bird("parrot") {
    override fun fly() {
        super.fly()
        println(sing())
    }
}

interface Swimmer {
    fun swim() {
        println("paddling")
    }
}

class Duck : Bird("duck"), Swimmer {
    override fun swim() = TODO()
}

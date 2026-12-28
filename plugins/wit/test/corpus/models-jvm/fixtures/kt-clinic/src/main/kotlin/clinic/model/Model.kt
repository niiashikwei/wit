package clinic.model

import java.time.LocalDate
import java.time.LocalDateTime
import javax.persistence.*

@Entity
@Table(name = "people")
@Inheritance(strategy = InheritanceType.JOINED)
open class Person(
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    open var id: Long? = null,
    @Column(name = "given_name") open var givenName: String = "",
    @Column(name = "family_name") open var familyName: String = "",
    open var phone: String? = null,
)

@Entity
@Table(name = "doctors")
@PrimaryKeyJoinColumn(name = "person_id")
class Doctor(
    var licence: String = "",
    @Enumerated(EnumType.STRING) var speciality: Speciality = Speciality.GENERAL,
) : Person(), Clinician

@Entity
@Table(name = "patients")
class Patient(
    @Column(name = "born_on") var bornOn: LocalDate? = null,
    @ManyToOne(targetEntity = Doctor::class)
    @JoinColumn(name = "gp_id")
    var gp: Clinician? = null,
    @OneToOne(cascade = [CascadeType.ALL])
    @JoinColumn(name = "record_id")
    var record: MedicalRecord? = null,
) : Person()

interface Clinician

enum class Speciality { GENERAL, CARDIOLOGY }

@Entity
@Table(name = "medical_records")
class MedicalRecord(
    @Id @GeneratedValue var id: Long? = null,
    @Lob var notes: String = "",
    @OneToOne(mappedBy = "record") var patient: Patient? = null,
    @ElementCollection var allergies: MutableSet<String> = mutableSetOf(),
)

@Entity
class Appointment(
    @Id @GeneratedValue var id: Long? = null,
    @ManyToOne(optional = false) var patient: Patient? = null,
    @ManyToOne(optional = false) @JoinColumn(name = "doctor_id") var doctor: Doctor? = null,
    var startsAt: LocalDateTime? = null,
    @Column(name = "duration_min") var durationMinutes: Int = 15,
    @Transient var reminderSent: Boolean = false,
)

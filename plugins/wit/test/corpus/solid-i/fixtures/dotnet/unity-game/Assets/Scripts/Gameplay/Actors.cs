using Arena.Core;
using UnityEngine;
using UnityEngine.EventSystems;

namespace Arena.Gameplay
{
    public class Enemy : MonoBehaviour, IDamageable, ISaveable
    {
        [SerializeField] private float maxHealth = 100f;
        private float _health;

        public float Health => _health;
        public string SaveKey => $"enemy:{name}";

        private void Awake() => _health = maxHealth;

        public void TakeDamage(float amount, GameObject source)
        {
            _health = Mathf.Max(0, _health - amount);
            if (_health == 0) Kill();
        }

        public void Heal(float amount) => _health = Mathf.Min(maxHealth, _health + amount);

        public void Kill() => Destroy(gameObject);

        public string Capture() => JsonUtility.ToJson(new { _health, transform.position });

        public void Restore(string state) => _health = JsonUtility.FromJson<float>(state);
    }

    public class ExplosiveBarrel : MonoBehaviour, IDamageable
    {
        [SerializeField] private float health = 20f;
        [SerializeField] private GameObject explosionPrefab;

        public float Health => health;

        public void TakeDamage(float amount, GameObject source)
        {
            health -= amount;
            if (health <= 0) Kill();
        }

        public void Heal(float amount)
        {
            throw new System.NotSupportedException("barrels cannot heal");
        }

        public void Kill()
        {
            Instantiate(explosionPrefab, transform.position, Quaternion.identity);
            Destroy(gameObject);
        }
    }

    public class Door : MonoBehaviour, IInteractable
    {
        [SerializeField] private bool locked;
        private bool _open;

        public string Prompt => _open ? "Close" : "Open";

        public bool CanInteract(GameObject actor) => !locked;

        public void Interact(GameObject actor)
        {
            _open = !_open;
            GetComponent<Animator>().SetBool("Open", _open);
        }

        public void OnFocus() { }

        public void OnBlur() { }
    }

    public class Chest : MonoBehaviour, IInteractable, ISaveable
    {
        [SerializeField] private string[] loot;
        private bool _looted;

        public string Prompt => "Loot";
        public string SaveKey => $"chest:{name}";

        public bool CanInteract(GameObject actor) => !_looted;

        public void Interact(GameObject actor)
        {
            _looted = true;
            actor.SendMessage("AddItems", loot);
        }

        public void OnFocus() => GetComponent<Outline>().enabled = true;

        public void OnBlur() => GetComponent<Outline>().enabled = false;

        public string Capture() => _looted ? "1" : "0";

        public void Restore(string state) => throw new System.NotImplementedException();
    }

    public class Rifle : MonoBehaviour, IWeapon
    {
        [SerializeField] private int magazine = 30;
        private int _ammo;

        public int Ammo => _ammo;

        public void Fire(Vector3 origin, Vector3 direction)
        {
            if (_ammo <= 0) return;
            _ammo--;
            if (Physics.Raycast(origin, direction, out var hit, 200f)) hit.collider.GetComponent<IDamageable>()?.TakeDamage(25f, gameObject);
        }

        public void Reload() => _ammo = magazine;

        public void AltFire(Vector3 origin, Vector3 direction)
        {
        }
    }

    public class GrenadeLauncher : MonoBehaviour, IWeapon
    {
        [SerializeField] private Rigidbody grenade;
        public int Ammo { get; private set; } = 6;

        public void Fire(Vector3 origin, Vector3 direction)
        {
            var g = Instantiate(grenade, origin, Quaternion.LookRotation(direction));
            g.AddForce(direction * 15f, ForceMode.VelocityChange);
            Ammo--;
        }

        public void Reload() => Ammo = 6;

        public void AltFire(Vector3 origin, Vector3 direction) => Fire(origin, direction + Vector3.up * 0.5f);
    }

    public class HealthPickupButton : MonoBehaviour, IPointerClickHandler, IPointerEnterHandler, IPointerExitHandler
    {
        public void OnPointerClick(PointerEventData eventData) => FindObjectOfType<Player>().Heal(25f);

        public void OnPointerEnter(PointerEventData eventData) => transform.localScale = Vector3.one * 1.1f;

        public void OnPointerExit(PointerEventData eventData) => transform.localScale = Vector3.one;
    }
}

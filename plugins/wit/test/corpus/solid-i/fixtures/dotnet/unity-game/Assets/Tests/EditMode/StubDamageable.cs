using Arena.Core;
using UnityEngine;

namespace Arena.Tests
{
    public class StubDamageable : IDamageable
    {
        public float Health { get; private set; } = 10;
        public void TakeDamage(float amount, GameObject source) => Health -= amount;
        public void Heal(float amount) => throw new System.NotImplementedException();
        public void Kill() => throw new System.NotImplementedException();
    }
}
